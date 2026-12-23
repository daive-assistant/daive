import { randomUUID } from "node:crypto"
import type { Text } from "@daive/sdk/contracts"
import {
  type Connection,
  type GraphQLClient,
  PluginSettings,
  type RemoteError,
  Store,
} from "@daive/sdk/server"
import { Data, Effect, Schema, type Scope, Semaphore, Stream, SubscriptionRef } from "effect"
import { LinearMessages as M } from "../../messages.ts"
import { type ChangeResult, type NewIssue, parseKey } from "../../shared/index.ts"
import type { LinearConnection } from "../adapters/graphql.ts"
import {
  appliedOf,
  type LinearWrite,
  movedOf,
  requestOf,
  type WriteChange,
  writesOf,
} from "../domain/writes.ts"
import { readSettings } from "./settings.ts"
import { type Sync, teamsOfRows } from "./sync.ts"

/**
 * The one door through which Daive writes to Linear: the only file that calls a mutation of the
 * GraphQL client, each sent once and never again, inside `synced.writing` so that what the next
 * read finds changed is known as Daive's own. For each issue, under a lock of its own:
 *
 * 1. writing is allowed (`allowWrites`), and the issue's team is not one where the key cannot
 *    write (`readOnlyTeams`, learned from a `FORBIDDEN`, forgotten when the key changes);
 * 2. the issue is read again: a field the change expected that moved is `moved`, nothing sent;
 * 3. each write of the change is sent, once;
 * 4. no answer: read again; the change is there, `done`; else `unknown`, said plainly;
 * 5. the copy reads again, outside `applied`.
 *
 * Whose text leaves is not its concern: Claude's is made inert before it gets here, mine leaves as
 * I wrote it.
 */

/** A write that did not go, or whose end is not known: in my words, and in English for a model. */
export class WriteFailed extends Data.TaggedError("WriteFailed")<{
  readonly message: Text
  readonly reason: string
  readonly outcome: "refused" | "unknown"
}> {}

export interface Writer {
  /**
   * One change, through the gate: never fails, its end is its result. Mine (`IssueChange`), or
   * Claude's, which may replace the description too.
   */
  readonly apply: (change: WriteChange) => Effect.Effect<ChangeResult>
  /** A comment on the issue `id`, its text as it is given. */
  readonly comment: (input: {
    readonly id: string
    readonly body: string
  }) => Effect.Effect<void, WriteFailed>
  /** A new issue: its key. */
  readonly create: (
    input: NewIssue,
  ) => Effect.Effect<{ readonly id: string; readonly key: string }, WriteFailed>
  /** Writing is on, now: read again each time, the setting may change while a card waits. */
  readonly allowed: Effect.Effect<boolean>
}

const MutationAnswer = Schema.Unknown

const CreatedAnswer = Schema.Struct({
  issueCreate: Schema.Struct({
    success: Schema.Boolean,
    issue: Schema.NullOr(Schema.Struct({ id: Schema.String, identifier: Schema.String })),
  }),
})

/** Whether Linear may have taken a write it did not answer: nothing, or a failure on its side. */
const unanswered = (error: RemoteError): boolean =>
  error.reason === "unreachable" ||
  error.reason === "unexpected" ||
  (error.reason === "failed" && (error.status === null || error.status >= 500))

/** Why Linear did not take a write it answered: my words, and English for a model. */
const refusalOf = (error: RemoteError, team: string): { message: Text; reason: string } => {
  switch (error.reason) {
    case "forbidden":
      return {
        message: M.text("write.readOnly", { team }),
        reason: `This key cannot write in ${team}. Nothing was changed. Do not retry.`,
      }
    case "refused":
      return {
        message: M.text("state.refused"),
        reason: "Linear refused the key. Nothing was changed. Do not retry.",
      }
    case "limited":
      return {
        message: M.text("write.limited"),
        reason: "Linear asks to slow down. Nothing was sent. Do not retry.",
      }
    case "missing":
      return {
        message: M.text("kind.missing"),
        reason:
          "Linear does not know this issue, or the key cannot see it. Nothing was changed. Do not retry.",
      }
    default:
      return {
        message: M.text("write.failed"),
        reason: "Linear refused the change. Nothing was changed. Do not retry.",
      }
  }
}

/** Why the issue could not be read before writing: nothing was sent. */
const unreadOf = (error: RemoteError): { message: Text; reason: string } =>
  error.reason === "missing" || error.reason === "forbidden"
    ? {
        message: M.text("kind.missing"),
        reason: "Linear does not know this issue, or the key cannot see it. Nothing was sent.",
      }
    : error.reason === "refused"
      ? { message: M.text("state.refused"), reason: "Linear refused the key. Nothing was sent." }
      : {
          message: M.text("write.unread"),
          reason: `Linear could not be read before writing (${error.reason}). Nothing was sent.`,
        }

const result = (id: string, outcome: ChangeResult["outcome"], message: Text | null) =>
  ({ id, outcome, message }) satisfies ChangeResult

export const makeWriter = (input: {
  readonly graphql: GraphQLClient<LinearConnection>
  readonly connection: Connection<LinearConnection>
  readonly sync: Sync
  readonly readOnlyTeams: SubscriptionRef.SubscriptionRef<ReadonlyArray<string>>
}): Effect.Effect<Writer, never, PluginSettings | Store | Scope.Scope> =>
  Effect.gen(function* () {
    const { graphql, connection, sync, readOnlyTeams } = input
    const settings = yield* PluginSettings
    const store = yield* Store
    const scope = yield* Effect.scope
    const locks = new Map<string, Semaphore.Semaphore>()

    // A key that changes may write where the one before could not.
    yield* connection.changes.pipe(
      Stream.runForEach(() => SubscriptionRef.set(readOnlyTeams, [])),
      Effect.forkScoped,
    )

    const allowed = Effect.map(
      Effect.provideService(readSettings, PluginSettings, settings),
      (read) => read.allowWrites,
    )

    /** Under the lock of `id`: one write at a time on an issue. */
    const locked = <A, E>(id: string, effect: Effect.Effect<A, E>) =>
      Effect.gen(function* () {
        let lock = locks.get(id)
        if (lock === undefined) {
          lock = yield* Semaphore.make(1)
          locks.set(id, lock)
        }
        return yield* lock.withPermit(effect)
      })

    /** What must hold before anything is read or sent: writing on, a key, a team that may write. */
    const gate = (team: string) =>
      Effect.gen(function* () {
        if (!(yield* allowed)) {
          return yield* new WriteFailed({
            message: M.text("write.off"),
            reason:
              "Daive may not write to Linear: the person turned writing off in the Linear settings. Nothing was sent. Do not retry.",
            outcome: "refused",
          })
        }
        const c = yield* connection.optional
        if (c === null) {
          return yield* new WriteFailed({
            message: M.text("connect.title"),
            reason: "Linear is not connected in Daive. Nothing was sent. Do not retry.",
            outcome: "refused",
          })
        }
        if ((yield* SubscriptionRef.get(readOnlyTeams)).includes(team)) {
          return yield* new WriteFailed({
            message: M.text("write.readOnly", { team }),
            reason: `This key cannot write in ${team}. Nothing was sent. Do not retry.`,
            outcome: "refused",
          })
        }
        return c
      })

    /** The issue `id` as Linear says it now. */
    const readNow = (id: string) =>
      sync.read(id).pipe(
        Effect.mapError((error) => new WriteFailed({ ...unreadOf(error), outcome: "refused" })),
        Effect.flatMap((issue) =>
          issue === null
            ? Effect.fail(
                new WriteFailed({
                  message: M.text("kind.missing"),
                  reason:
                    "Linear does not know this issue, or the key cannot see it. Nothing was sent.",
                  outcome: "refused",
                }),
              )
            : Effect.succeed(issue),
        ),
      )

    /** The copy reads again, on its own: what was written shows in the list. */
    const readAgain = Effect.asVoid(Effect.forkIn(sync.source.refresh(), scope))

    /**
     * `what` sent to Linear, once, marked as Daive's own on the issue `id`: a `FORBIDDEN` makes
     * the team one the key cannot write in.
     */
    const send = <A, I>(
      c: LinearConnection,
      id: string,
      team: string,
      what: LinearWrite,
      schema: Schema.Codec<A, I>,
    ) =>
      sync.source
        .writing("issue", id, graphql.mutate(c, requestOf(what), schema))
        .pipe(
          Effect.tapError((error) =>
            error.reason === "forbidden"
              ? SubscriptionRef.update(readOnlyTeams, (teams) =>
                  teams.includes(team) ? teams : [...teams, team],
                )
              : Effect.void,
          ),
        )

    const applyLocked = (change: WriteChange) =>
      Effect.gen(function* () {
        const held = yield* sync.byId(change.id)
        const c = yield* gate(held?.team.key ?? "")
        const now = yield* readNow(change.id)
        if (held === null) yield* gate(now.team.key)
        const moved = movedOf(change, now)
        if (moved !== null) return result(change.id, "moved", moved)
        for (const what of writesOf(change, now)) {
          const sent = yield* Effect.result(send(c, now.id, now.team.key, what, MutationAnswer))
          if (sent._tag === "Success") continue
          const error = sent.failure
          if (!unanswered(error)) {
            return result(change.id, "refused", refusalOf(error, now.team.key).message)
          }
          // Not answered: Linear may have it. Read again, never send again.
          const again = yield* Effect.result(sync.read(change.id))
          const there =
            again._tag === "Success" && again.success !== null && appliedOf(change, again.success)
          return there
            ? result(change.id, "done", null)
            : result(change.id, "unknown", M.text("write.unknown"))
        }
        return result(change.id, "done", null)
      }).pipe(
        Effect.catchTag("WriteFailed", (failed) =>
          Effect.succeed(result(change.id, failed.outcome, failed.message)),
        ),
      )

    const apply = Effect.fn("linear.Writer.apply")(function* (change: WriteChange) {
      const ended = yield* locked(change.id, applyLocked(change))
      if (ended.outcome === "done" || ended.outcome === "unknown") yield* readAgain
      return ended
    })

    const comment = Effect.fn("linear.Writer.comment")(function* (input: {
      readonly id: string
      readonly body: string
    }) {
      if (input.body.trim() === "") {
        return yield* new WriteFailed({
          message: M.text("comment.empty"),
          reason: "The comment is empty. Nothing was sent.",
          outcome: "refused",
        })
      }
      yield* locked(
        input.id,
        Effect.gen(function* () {
          const held = yield* sync.byId(input.id)
          yield* gate(held?.team.key ?? "")
          const issue = held ?? (yield* readNow(input.id))
          const c = yield* gate(issue.team.key)
          return yield* send(
            c,
            issue.id,
            issue.team.key,
            { _tag: "Comment", issueId: issue.id, body: input.body },
            MutationAnswer,
          ).pipe(
            Effect.mapError((error) =>
              unanswered(error)
                ? new WriteFailed({
                    message: M.text("write.unknown"),
                    reason:
                      "Linear did not answer: the comment may have been posted. Check the issue before calling again. Do not retry.",
                    outcome: "unknown",
                  })
                : new WriteFailed({ ...refusalOf(error, issue.team.key), outcome: "refused" }),
            ),
          )
        }),
      )
      yield* readAgain
    })

    const create = Effect.fn("linear.Writer.create")(function* (input: NewIssue) {
      const title = input.title.trim()
      if (title === "") {
        return yield* new WriteFailed({
          message: M.text("create.noTitle"),
          reason: "The issue needs a title. Nothing was sent.",
          outcome: "refused",
        })
      }
      const teams = teamsOfRows(yield* store.rows({ kind: "team" }))
      const team = teams.find(
        (one) => one.id === input.team || one.key === input.team.trim().toUpperCase(),
      )
      if (team === undefined) {
        return yield* new WriteFailed({
          message: M.text("issue.teamMissing", { team: input.team }),
          reason: `Linear has no team ${input.team} here. The teams are: ${teams.map((one) => one.key).join(", ")}. Nothing was sent.`,
          outcome: "refused",
        })
      }
      let parentId: string | null = null
      if (input.parent !== null && input.parent.trim() !== "") {
        const key = parseKey(input.parent)
        const parent = key === null ? null : yield* sync.byKey(key.key)
        if (parent === null) {
          return yield* new WriteFailed({
            message: M.text("issue.notFound", { key: input.parent.trim() }),
            reason: `${input.parent.trim()} is not an issue Daive knows. Nothing was sent.`,
            outcome: "refused",
          })
        }
        parentId = parent.id
      }
      // Chosen here: the new issue is Daive's own before Linear answers, and can be read again.
      const id = randomUUID()
      const c = yield* gate(team.key)
      const sent = yield* Effect.result(
        send(
          c,
          id,
          team.key,
          {
            _tag: "CreateIssue",
            id,
            teamId: team.id,
            title,
            description: input.description,
            parentId,
          },
          CreatedAnswer,
        ),
      )
      yield* readAgain
      if (sent._tag === "Success" && sent.success.issueCreate.issue !== null) {
        return { id, key: sent.success.issueCreate.issue.identifier }
      }
      if (sent._tag === "Failure" && !unanswered(sent.failure)) {
        return yield* new WriteFailed({ ...refusalOf(sent.failure, team.key), outcome: "refused" })
      }
      // Not answered, or answered without it: read again, never send again.
      const again = yield* Effect.result(sync.read(id))
      if (again._tag === "Success" && again.success !== null) {
        return { id, key: again.success.key }
      }
      return yield* new WriteFailed({
        message: M.text("write.unknown"),
        reason:
          "Linear did not answer: the issue may have been created. Check Linear before calling again. Do not retry.",
        outcome: "unknown",
      })
    })

    return { apply, comment, create, allowed } satisfies Writer
  })
