import {
  FieldReadFailed,
  Refused,
  type RunSummary,
  type Text,
  type Workspace,
} from "@daive/sdk/contracts"
import {
  type Connection,
  type GraphQLClient,
  type RemoteError,
  Runs,
  SourceFailed,
  Store,
  Workspaces,
} from "@daive/sdk/server"
import {
  Clock,
  Duration,
  Effect,
  Option,
  Schedule,
  Schema,
  type Scope,
  Stream,
  SubscriptionRef,
} from "effect"
import { LinearMessages as M } from "../../messages.ts"
import {
  ISSUE_KIND,
  type Issue,
  type IssueComment,
  type IssueDetail,
  OPENED_AT_MOST,
  type OpenedParams,
  Person,
  parseKey,
  type SubIssue,
  SYNCED_KEY,
  startMoveOf,
  type TeamValues,
} from "../../shared/index.ts"
import type { LinearConnection } from "../adapters/graphql.ts"
import { issueOf, issueOfRow, issueRowOf } from "../domain/issue.ts"
import {
  type CommentNode,
  CommentsAnswer,
  commentsQuery,
  IssuesByIdAnswer,
  issueByKeyQuery,
} from "../domain/queries.ts"
import type { Folders } from "./folders.ts"
import { cyclesOf, type Pace, type Sync, teamsOfRows } from "./sync.ts"
import type { Works } from "./work.ts"

/**
 * The page of an issue: the issue from the copy, so that it opens at once and offline; else read
 * from Linear by its key and kept read while its page is open (the source `opened`, one instance
 * per issue outside the copy, 50 at most, closed after a day unwatched, as GitLab's). Its comments
 * and its sub-issues of other teams are read when the page opens, then every minute while it is
 * watched; offline, the page says they were not read. And what a team offers its issues, for the
 * pickers.
 */

/** How often the comments of an open page are read again. */
const COMMENTS_EVERY = Duration.seconds(60)

/** How many of its last comments the field `comments` gives. */
const COMMENTS_IN_FIELD = 20

/** How long an issue opened outside the copy stays read once its page is no longer watched. */
const OPENED_FOR = Duration.days(1)

/** What the last read of the comments gave, kept across a failure. */
interface CommentsState {
  readonly comments: ReadonlyArray<IssueComment> | null
  readonly children: ReadonlyArray<SubIssue> | null
  readonly at: number | null
  readonly failed: Text | null
}

const NOT_READ: CommentsState = { comments: null, children: null, at: null, failed: null }

const isState = (read: CommentsState | Text): read is CommentsState => "children" in read

/** A comment as the page shows it: who wrote it, a person of the workspace or not. */
export const commentOf = (node: CommentNode): IssueComment => ({
  id: node.id,
  body: node.body,
  createdAt: node.createdAt,
  url: node.url,
  author: node.user?.name ?? node.externalUser?.name ?? node.botActor?.name ?? "",
  by: node.user !== null ? "person" : node.externalUser !== null ? "outside" : "bot",
})

/** Why the comments could not be read now, said on the page. */
const commentsFailedOf = (error: RemoteError | "paused"): Text =>
  error === "paused" || error.reason === "limited"
    ? M.text("issue.comments.limited")
    : error.reason === "unreachable" || (error.reason === "failed" && (error.status ?? 0) >= 500)
      ? M.text("issue.comments.unreachable")
      : M.text("issue.comments.failed")

/**
 * The sub-issues of an issue: those the copy holds, by key, then those Linear named that it does
 * not hold, by their key alone (a team the copy does not read).
 */
export const subIssuesOf = (
  copied: ReadonlyArray<Issue>,
  named: ReadonlyArray<{ readonly id: string; readonly key: string }> | null,
): ReadonlyArray<SubIssue> => {
  const held: ReadonlyArray<SubIssue> = copied
    .map((issue) => ({
      id: issue.id,
      key: issue.key,
      title: issue.title,
      state: { name: issue.state.name, type: issue.state.type },
      copied: true,
    }))
    .toSorted((a, b) => a.key.localeCompare(b.key, "en", { numeric: true }))
  const others = (named ?? [])
    .filter((one) => !copied.some((issue) => issue.id === one.id))
    .map((one) => ({ id: one.id, key: one.key, title: null, state: null, copied: false }))
  return [...held, ...others]
}

export interface Issues {
  /** The page of an issue by its key, kept current while it is watched. */
  readonly watch: (key: string) => Stream.Stream<IssueDetail, Refused>
  /** What a team (its key or its id) offers its issues, from the copy. */
  readonly teamValues: (team: string) => Effect.Effect<TeamValues, Refused>
  /** Its last comments as Markdown, read from Linear now: the lazy field `comments`. */
  readonly commentsText: (issue: Issue) => Effect.Effect<string, FieldReadFailed>
}

const decodePerson = Schema.decodeUnknownOption(Person)

export const makeIssues = (input: {
  readonly graphql: GraphQLClient<LinearConnection>
  readonly connection: Connection<LinearConnection>
  readonly pace: Pace
  readonly sync: Sync
  readonly folders: Folders
  readonly works: Works
}): Effect.Effect<Issues, never, Store | Workspaces | Runs | Scope.Scope> =>
  Effect.gen(function* () {
    const { graphql, connection, pace, sync, folders, works } = input
    const store = yield* Store
    const workspaces = yield* Workspaces
    const runs = yield* Runs

    /** Whether Linear asked to slow down, now. */
    const paused = Effect.gen(function* () {
      const until = yield* SubscriptionRef.get(pace.pausedUntil)
      return until !== null && until > (yield* Clock.currentTimeMillis)
    })

    const opened = yield* store.source<OpenedParams>("opened", {
      read: (params) =>
        Effect.gen(function* () {
          if (yield* paused) {
            const until = (yield* SubscriptionRef.get(pace.pausedUntil)) ?? 0
            return yield* new SourceFailed({
              message: M.text("sync.limited", { at: until }),
              transport: true,
            })
          }
          const issue = yield* sync.read(params.id).pipe(Effect.mapError(connection.sourceFailedOf))
          // Gone, or out of the key's reach: the instance holds nothing.
          return { full: true, rows: { issue: issue === null ? [] : [issueRowOf(issue)] } }
        }),
    })

    /** The issues opened outside the copy, by id: their key, when their page was last watched, and by how many. */
    const followed = new Map<string, { key: string; at: number; watching: number }>()

    /** Whether the copy holds the issue `key`: it reads it then, and `opened` need not. */
    const isCopied = (key: string) =>
      Effect.map(
        store.count({
          kind: "issue",
          source: { name: "synced", key: SYNCED_KEY },
          where: { key },
        }),
        (count) => count > 0,
      )

    /** Keeps `issue` read while its page is watched, unless the copy holds it. */
    const follow = (issue: Issue) =>
      Effect.gen(function* () {
        const now = yield* Clock.currentTimeMillis
        const held = followed.get(issue.id)
        if (held !== undefined) {
          followed.set(issue.id, { key: issue.key, at: now, watching: held.watching + 1 })
          return
        }
        if (yield* isCopied(issue.key)) return
        // Room for one more: the one watched the longest ago, and watched by none, goes.
        while (followed.size >= OPENED_AT_MOST) {
          const idle = [...followed].filter(([, one]) => one.watching === 0)
          const oldest = idle.reduce<(typeof idle)[number] | null>(
            (a, b) => (a === null || b[1].at < a[1].at ? b : a),
            null,
          )
          if (oldest === null) break
          followed.delete(oldest[0])
          yield* opened.close(oldest[0])
        }
        followed.set(issue.id, { key: issue.key, at: now, watching: 1 })
        yield* opened.open(issue.id, { id: issue.id })
      })

    /** The page is no longer watched: its day starts now. */
    const unfollow = (id: string) =>
      Effect.flatMap(Clock.currentTimeMillis, (now) =>
        Effect.sync(() => {
          const held = followed.get(id)
          if (held !== undefined)
            followed.set(id, { ...held, at: now, watching: Math.max(0, held.watching - 1) })
        }),
      )

    // Every hour: an issue unwatched for a day, or that the copy now holds, is no longer read.
    yield* Effect.gen(function* () {
      const now = yield* Clock.currentTimeMillis
      for (const [id, { key, at, watching }] of [...followed]) {
        const stale = watching === 0 && now - at >= Duration.toMillis(OPENED_FOR)
        if (stale || (yield* isCopied(key))) {
          followed.delete(id)
          yield* opened.close(id)
        }
      }
    }).pipe(Effect.repeat(Schedule.spaced(Duration.hours(1))), Effect.forkScoped)

    const notFound = (key: string) => new Refused({ message: M.text("issue.notFound", { key }) })

    /** The issue `key` names: the copy's, else Linear's now. */
    const locate = Effect.fn("linear.Issues.locate")(function* (key: string) {
      const parsed = parseKey(key)
      if (parsed === null) return yield* notFound(key.trim())
      const held = yield* sync.byKey(parsed.key)
      if (held !== null) return held
      // A key of a team Linear does not have here is asked nothing.
      if (!(yield* sync.knownTeams).includes(parsed.team)) return yield* notFound(parsed.key)
      const c = yield* connection.optional
      if (c === null) return yield* new Refused({ message: M.text("connect.title") })
      if (yield* paused) {
        const until = (yield* SubscriptionRef.get(pace.pausedUntil)) ?? 0
        return yield* new Refused({ message: M.text("sync.limited", { at: until }) })
      }
      const answer = yield* graphql
        .query(c, issueByKeyQuery(parsed.team, parsed.number), IssuesByIdAnswer)
        .pipe(
          Effect.mapError((error) =>
            error.reason === "missing" || error.reason === "forbidden"
              ? notFound(parsed.key)
              : new Refused({ message: connection.failedOf(error).message }),
          ),
        )
      const node = answer.issues.nodes.find(
        (one) => one.identifier === parsed.key && one.archivedAt === null,
      )
      if (node === undefined) return yield* notFound(parsed.key)
      const teams = teamsOfRows(yield* store.rows({ kind: "team" }))
      return issueOf(node, cyclesOf(teams))
    })

    /** Its comments and the sub-issues Linear names, read now. */
    const readComments = (id: string): Effect.Effect<CommentsState | Text> =>
      Effect.gen(function* () {
        if (yield* paused) return commentsFailedOf("paused")
        const c = yield* connection.optional
        if (c === null) return M.text("issue.comments.failed")
        const read = yield* graphql.query(c, commentsQuery(id), CommentsAnswer).pipe(Effect.result)
        if (read._tag === "Failure") return commentsFailedOf(read.failure)
        return {
          comments: read.success.issue.comments.nodes
            .map(commentOf)
            .toSorted((a, b) => a.createdAt.localeCompare(b.createdAt)),
          children: read.success.issue.children.nodes.map((one) => ({
            id: one.id,
            key: one.identifier,
            title: one.title,
            state: one.state,
            copied: false,
          })),
          at: yield* Clock.currentTimeMillis,
          failed: null,
        }
      })

    /** The comments while the page is watched: at once, then every minute; the last ones kept. */
    const commentsOfPage = (id: string): Stream.Stream<CommentsState> =>
      Stream.fromEffectSchedule(readComments(id), Schedule.spaced(COMMENTS_EVERY)).pipe(
        Stream.scan(
          () => NOT_READ,
          (was, read): CommentsState => (isState(read) ? read : { ...was, failed: read }),
        ),
      )

    const workspacesNow: Stream.Stream<ReadonlyArray<Workspace>> = Stream.concat(
      Stream.fromEffect(workspaces.list),
      workspaces.changes,
    )

    /** When the last run on the issue `id` was made: at once, then as runs change. */
    const lastRunOf = (id: string): Stream.Stream<number | null> => {
      const on = (all: ReadonlyArray<RunSummary>) =>
        all
          .filter((run) =>
            Object.values(run.targets).some((refs) =>
              refs.some((ref) => ref.kind === ISSUE_KIND && ref.id === id),
            ),
          )
          .reduce<number | null>(
            (at, run) => (at === null || run.createdAt > at ? run.createdAt : at),
            null,
          )
      return Stream.concat(
        Stream.fromEffect(runs.list({ target: { kind: ISSUE_KIND, id }, limit: 1 })),
        runs.changes,
      ).pipe(
        Stream.map(on),
        Stream.scan(
          (): number | null => null,
          (was, now) => (now === null ? was : was === null || now > was ? now : was),
        ),
      )
    }

    const watch = (key: string): Stream.Stream<IssueDetail, Refused> =>
      Stream.unwrap(
        Effect.gen(function* () {
          const found = yield* locate(key)
          yield* follow(found)
          const rows = store.watch({ kind: "issue", where: { parent: found.id } })
          return Stream.zipLatestAll(
            rows,
            commentsOfPage(found.id),
            workspacesNow,
            folders.changes,
            lastRunOf(found.id),
            works.changes,
          ).pipe(
            Stream.mapEffect(([children, comments, all, , lastRunAt]) =>
              Effect.gen(function* () {
                // From the copy (or the instance that reads it); as found until its first read.
                const row = yield* store.get("issue", found.id)
                const issue = (Option.isSome(row) ? issueOfRow(row.value) : null) ?? found
                const copied = children.flatMap((one) => {
                  const child = issueOfRow(one)
                  return child === null ? [] : [child]
                })
                const folder = folders.choiceOf(issue, all)
                const team =
                  teamsOfRows(yield* store.rows({ kind: "team" })).find(
                    (one) => one.id === issue.team.id,
                  ) ?? null
                return {
                  item: yield* sync.item(issue),
                  subIssues: subIssuesOf(copied, comments.children),
                  comments: comments.comments,
                  commentsAt: comments.at,
                  commentsFailed: comments.failed,
                  folder: folder.choice,
                  folderRule: folder.rule?.text ?? null,
                  startsFrom: yield* folders.startsFrom(issue),
                  start: startMoveOf(issue, team),
                  lastRunAt,
                } satisfies IssueDetail
              }),
            ),
            Stream.changesWith((a, b) => JSON.stringify(a) === JSON.stringify(b)),
            Stream.ensuring(unfollow(found.id)),
          )
        }),
      )

    const teamValues = Effect.fn("linear.Issues.teamValues")(function* (team: string) {
      const teams = teamsOfRows(yield* store.rows({ kind: "team" }))
      const found = teams.find((one) => one.id === team || one.key === team.toUpperCase())
      if (found === undefined) {
        return yield* new Refused({ message: M.text("issue.teamMissing", { team }) })
      }
      const labels = (yield* store.rows({ kind: "label" })).flatMap((row) => {
        const data = row.data as { id?: unknown; name?: unknown; team?: unknown }
        return typeof data.id === "string" &&
          typeof data.name === "string" &&
          (data.team === null || data.team === found.id)
          ? [{ id: data.id, name: data.name }]
          : []
      })
      const members = (yield* store.rows({ kind: "user" })).flatMap((row) =>
        Option.toArray(decodePerson(row.data)).filter((person) =>
          found.members.includes(person.id),
        ),
      )
      const projects = (yield* store.rows({ kind: "project" })).flatMap((row) => {
        const data = row.data as { id?: unknown; name?: unknown }
        return typeof data.id === "string" && typeof data.name === "string"
          ? [{ id: data.id, name: data.name }]
          : []
      })
      return {
        states: found.states,
        labels: labels.toSorted((a, b) => a.name.localeCompare(b.name)),
        members: members
          .map((person) => ({ id: person.id, name: person.name, handle: person.handle }))
          .toSorted((a, b) => a.name.localeCompare(b.name)),
        projects: projects.toSorted((a, b) => a.name.localeCompare(b.name)),
        cycles: found.activeCycle === null ? [] : [found.activeCycle],
      } satisfies TeamValues
    })

    /** The last comments of an issue, as Markdown: who wrote each, when, and what. */
    const commentsText = (issue: Issue): Effect.Effect<string, FieldReadFailed> =>
      Effect.flatMap(readComments(issue.id), (read) =>
        isState(read)
          ? Effect.succeed(
              (read.comments ?? [])
                .slice(-COMMENTS_IN_FIELD)
                .map(
                  (comment) =>
                    `**${comment.author === "" ? "Someone" : comment.author}**, ${comment.createdAt}:\n\n${comment.body}`,
                )
                .join("\n\n---\n\n"),
            )
          : Effect.fail(new FieldReadFailed({ message: read })),
      )

    return { watch, teamValues, commentsText }
  })
