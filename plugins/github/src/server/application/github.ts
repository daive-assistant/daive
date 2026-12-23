import { Refused, RemoteFailed, type Text } from "@daive/sdk/contracts"
import {
  type Connection,
  PluginSettings,
  type RemoteError,
  type Row,
  SourceFailed,
  Store,
  Workspaces,
} from "@daive/sdk/server"
import {
  Clock,
  Context,
  Effect,
  Latch,
  Layer,
  Option,
  Schema,
  Stream,
  SubscriptionRef,
} from "effect"
import { GitHubMessages } from "../../messages.ts"
import { filterMatches, subjectOf } from "../../shared/filter.ts"
import {
  type CloseReason,
  type Discussion,
  DiscussionNote,
  type Found,
  type GitHubState,
  type IssueDetail,
  type IssuesState,
  type PullRequest,
  type PullRequestChecks,
  PullRequestCommits,
  type PullRequestDetail,
  type PullRequestItem,
  type PullRequestView,
} from "../../shared/model.ts"
import { originOf, type Reference, referenceOf } from "../../shared/reference.ts"
import { SYNCED_KEY } from "../../shared/store.ts"
import type { Connection as GitHubConnection } from "../adapters/github.ts"
import { RestUpdated, RestWritten } from "../domain/answers.ts"
import { checksOf } from "../domain/checks.ts"
import type { FilesRead } from "../domain/diff.ts"
import { isGoing } from "../domain/freshness.ts"
import type { IssueRead, PullRequestRead } from "../domain/read.ts"
import {
  byActivity,
  byIssueActivity,
  checksRowOf,
  discussionOf,
  type IssueRow,
  type ItemRow,
  issueItemOf,
  issueRowOf,
  issueRowOfRead,
  itemOf,
  type PullRequestRow,
  pullRequestRowOf,
  pullRequestRowOfRead,
  subjectOfRow,
} from "../domain/rows.ts"
import {
  blocksOf,
  issueStageOf,
  STAGES,
  stageOf,
  stagesOf,
  VIEWS,
  viewOf,
} from "../domain/stages.ts"
import { workspaceFor } from "../domain/workspace.ts"
import type { GitHubWrite } from "../domain/writes.ts"
import type { Pace } from "./pace.ts"
import type { Reader } from "./reader.ts"
import { readSettings } from "./settings.ts"
import type { Sources, SyncedKind, WholeRead } from "./sources.ts"
import { type Filters, idsOf, type Views, viewInfoOf } from "./views.ts"
import { writeFailedOf } from "./writes.ts"

/** How many pull requests the palette is given at most. */
const MATCHES = 20

/** GitHub's longest comment. */
const MAX_COMMENT = 65_536

/** What a page asks for: by its reference, read now from GitHub when `fresh`. */
export type Ask = Reference & { readonly fresh?: boolean | undefined }

/** A pull request as a model or a function reads it: its row, and what it owns. */
export interface WholePullRequest {
  readonly row: PullRequestRow
  readonly discussions: ReadonlyArray<Discussion>
  readonly checks: PullRequestChecks
}

export interface WholeIssue {
  readonly row: IssueRow
  readonly comments: ReadonlyArray<DiscussionNote>
}

type Failed = RemoteError | RemoteFailed

/**
 * What the plugin's pages, its target kinds and its functions read: the store first, GitHub now for
 * what it does not hold. One door to write, `write`, which the functions, the review and my two
 * gestures on an issue (`setIssueState`, `addIssueComment`) send through.
 */
export class GitHub extends Context.Service<
  GitHub,
  {
    /** The views and their pull requests, at once and on every change. */
    readonly state: Stream.Stream<GitHubState>
    /** The copied issues, at once and on every change. */
    readonly issues: Stream.Stream<IssuesState>
    readonly byReference: (ask: Ask) => Effect.Effect<PullRequestDetail, RemoteFailed>
    readonly issueByReference: (ask: Ask) => Effect.Effect<IssueDetail, RemoteFailed>
    /** Whether `ref` is a pull request or an issue. */
    readonly found: (ref: Reference) => Effect.Effect<Found, RemoteFailed>
    readonly commitsByReference: (ref: Reference) => Effect.Effect<PullRequestCommits, RemoteFailed>
    readonly matches: (query: string) => Effect.Effect<ReadonlyArray<PullRequestItem>>
    /** The pull request, or the issue, of the global id `id`: held, else read now; `null` for none. */
    readonly pullRequest: (id: string) => Effect.Effect<PullRequestRow | null, RemoteFailed>
    readonly issue: (id: string) => Effect.Effect<IssueRow | null, RemoteFailed>
    /**
     * What `ref` names, with its global id: held, else read now, and then followed. `null` when
     * GitHub knows none, or while it is not configured.
     */
    readonly idOf: (
      ref: Reference,
    ) => Effect.Effect<{ readonly kind: SyncedKind; readonly id: string } | null, RemoteFailed>
    /** The same from the store alone: nothing is read nor followed. */
    readonly heldIdOf: (
      ref: Reference,
    ) => Effect.Effect<{ readonly kind: SyncedKind; readonly id: string } | null>
    /** Its threads and its checks beside its row: held, or read again now when `fresh`. */
    readonly wholePullRequest: (
      row: PullRequestRow,
      fresh: boolean,
    ) => Effect.Effect<WholePullRequest, RemoteFailed>
    readonly wholeIssue: (row: IssueRow, fresh: boolean) => Effect.Effect<WholeIssue, RemoteFailed>
    /** Its commits, newest first: held, else read now. */
    readonly commitsOf: (row: PullRequestRow) => Effect.Effect<PullRequestCommits, RemoteFailed>
    /** The row as GitHub says it now: what a write checks just before it leaves. */
    readonly current: <R extends ItemRow>(row: R) => Effect.Effect<Now<R>, Failed>
    /** The files it changes, read now: where a comment of a review may go. */
    readonly files: (row: PullRequestRow) => Effect.Effect<FilesRead, Failed>
    /** Whether its repository has the label `name`. */
    readonly hasLabel: (row: ItemRow, name: string) => Effect.Effect<boolean, Failed>
    /**
     * The one door to write on GitHub: sends `what` on it once, never again, its answer decoded
     * with `answer`. Marked as Daive's own doing (`DataSourceHandle.writing`): what the next read
     * finds changed on it tells nobody. Its error is GitHub's own, for the function to say.
     */
    readonly write: <A, I>(
      row: ItemRow,
      what: GitHubWrite,
      answer: Schema.Codec<A, I>,
    ) => Effect.Effect<A, Failed>
    /** Closes the issue `id`, with why, or opens it again: my gesture on its page. */
    readonly setIssueState: (
      id: string,
      to: "open" | CloseReason,
    ) => Effect.Effect<IssueDetail, Refused>
    /** Posts on the issue `id` the comment I typed, as I typed it. */
    readonly addIssueComment: (id: string, text: string) => Effect.Effect<IssueDetail, Refused>
  }
>()("@daive/plugin-github/GitHub") {
  static readonly make = (input: {
    readonly reader: Reader
    readonly pace: Pace
    readonly connection: Connection<GitHubConnection>
    readonly sources: Sources
    readonly views: Views
    readonly filters: Filters
  }) =>
    Layer.effect(
      GitHub,
      Effect.gen(function* () {
        const { reader, pace, connection, sources, views, filters } = input
        const store = yield* Store
        const settings = yield* PluginSettings
        const workspaces = yield* Workspaces
        const scope = yield* Effect.scope
        const settingsNow = Effect.provideService(readSettings, PluginSettings, settings)
        const missing = GitHubMessages.text("read.missing")

        // A row that no longer decodes was written by an older plugin: the store is read again,
        // once, telling nobody.
        const stale = Latch.makeUnsafe(false)
        yield* stale.await.pipe(Effect.andThen(store.rebuild), Effect.forkScoped)
        const decoded =
          <A>(decode: (row: Row) => A | null) =>
          (row: Row): A | null => {
            const found = decode(row)
            if (found === null) Latch.openUnsafe(stale)
            return found
          }
        const pullRequestOf = decoded(pullRequestRowOf)
        const issueOf = decoded(issueRowOf)

        // ——— GitHub, now ———

        /** Reads with `run` as me, whoever I am when no read said it yet. */
        const readNow = (
          run: (
            github: GitHubConnection,
            as: Parameters<Reader["byId"]>[3],
            known: Parameters<Reader["byId"]>[4],
          ) => Effect.Effect<WholeRead | null, RemoteError>,
          held: PullRequestRow | null = null,
        ): Effect.Effect<ItemNow | null, Failed> =>
          Effect.gen(function* () {
            const github = yield* connection.current
            const { serviceAccounts } = yield* settingsNow
            const me =
              (yield* SubscriptionRef.get(sources.me)) ?? (yield* reader.user(github)).login
            const read = yield* run(
              github,
              { me, serviceAccounts, origin: originOf(github.url) },
              () => ({ teamAsksMe: held?.asksMe === true, before: held?.pullRequest ?? null }),
            )
            if (read === null) return null
            return read._tag === "Issue"
              ? { _tag: "Issue", row: issueRowOfRead(read, me), read }
              : {
                  _tag: "PullRequest",
                  row: pullRequestRowOfRead(read, {
                    me,
                    glimpse: held?.glimpse ?? "",
                    asksMe: held?.asksMe === true,
                  }),
                  read,
                }
          })

        const idNow = (id: string, held: PullRequestRow | null = null) =>
          readNow((github, as, known) => reader.byId(github, "me", id, as, known), held)
        const referenceNow = (ref: Reference, held: PullRequestRow | null = null) =>
          readNow((github, as, known) => reader.byReference(github, "me", ref, as, known), held)

        const failedOf = (error: Failed): RemoteFailed =>
          error._tag === "RemoteError" ? connection.failedOf(error, missing) : error
        const gone = () => new RemoteFailed({ message: missing, reason: "missing" })

        // ——— The store ———

        const heldBy = <A>(
          kind: SyncedKind,
          ref: Reference,
          decode: (row: Row) => A | null,
        ): Effect.Effect<{ readonly row: A; readonly fetchedAt: number } | null> =>
          store.rows({ kind, where: { reference: referenceOf(ref) } }).pipe(
            Effect.map((rows) => {
              for (const row of rows) {
                const found = decode(row)
                if (found !== null) return { row: found, fetchedAt: row.fetchedAt }
              }
              return null
            }),
          )

        const heldById = <A>(kind: SyncedKind, id: string, decode: (row: Row) => A | null) =>
          Effect.map(store.get(kind, id), Option.match({ onNone: () => null, onSome: decode }))

        const ownedBy = (id: string) => ({ owner: { kind: "pull_request", id } })

        const discussionsHeld = (id: string) =>
          store.rows({ kind: "thread", ...ownedBy(id) }).pipe(
            Effect.map((rows) =>
              rows
                .map(discussionOf)
                .filter((one) => one !== null)
                .sort((a, b) =>
                  (a.notes[0]?.createdAt ?? "").localeCompare(b.notes[0]?.createdAt ?? ""),
                ),
            ),
          )

        const checksHeld = (row: PullRequestRow) =>
          store
            .rows({ kind: "checks", ...ownedBy(row.pullRequest.id) })
            .pipe(
              Effect.map(
                (rows) =>
                  rows.map(checksRowOf).find((one) => one !== null) ??
                  checksOf({ sha: row.pullRequest.headSha, checks: [], total: 0, partial: false }),
              ),
            )

        const heldWhole = (row: PullRequestRow) =>
          Effect.all({
            row: Effect.succeed(row),
            discussions: discussionsHeld(row.pullRequest.id),
            checks: checksHeld(row),
          })

        /** The reader of a value read on demand, for a row it decodes. */
        const lazily = <R, A, I>(
          kind: SyncedKind,
          field: string,
          decode: (row: Row) => R | null,
          schema: Schema.Codec<A, I>,
          read: (row: R, github: GitHubConnection) => Effect.Effect<A, Failed>,
        ) =>
          store.lazyReader(kind, field, (row) =>
            Effect.gen(function* () {
              const found = decode(row)
              if (found === null) return yield* gone()
              const github = yield* connection.current
              return Schema.encodeSync(schema)(yield* read(found, github))
            }).pipe(
              Effect.mapError((error) =>
                error._tag === "RemoteError"
                  ? connection.sourceFailedOf(error)
                  : new SourceFailed({ message: error.message, transport: false }),
              ),
            ),
          )

        const Comments = Schema.Array(DiscussionNote)

        yield* lazily("pull_request", "commits", pullRequestOf, PullRequestCommits, (row, github) =>
          reader.commits(github, row.pullRequest, row.pullRequest.commits),
        )
        yield* lazily("issue", "comments", issueOf, Comments, (row) =>
          Effect.flatMap(idNow(row.issue.id), (now) =>
            now?._tag === "Issue" ? Effect.succeed(now.read.comments) : Effect.fail(gone()),
          ),
        )

        /** The value `field` of a row the store holds; `null` when it holds no such row. */
        const lazyOf = <A, I>(
          kind: SyncedKind,
          id: string,
          field: string,
          schema: Schema.Codec<A, I>,
        ) =>
          store.lazy(kind, id, field).pipe(
            Effect.mapError(
              (error) =>
                new RemoteFailed({
                  message: error.message,
                  reason: error.transport ? "unreachable" : "failed",
                }),
            ),
            Effect.map((value) =>
              Option.getOrNull(Option.flatMap(value, Schema.decodeUnknownOption(schema))),
            ),
          )

        // ——— A pull request ———

        const detailOf = (
          { row, discussions, checks }: WholePullRequest,
          readAt: number,
        ): Effect.Effect<PullRequestDetail> =>
          Effect.map(workspaces.list, (all) => {
            const pr = row.pullRequest
            return {
              pullRequest: pr,
              stage: stageOf(pr),
              blocks: blocksOf(pr),
              description: row.description,
              descriptionCut: row.descriptionCut,
              facts: row.facts,
              discussions,
              discussionsCut: row.discussionsCut,
              checks,
              workspace: workspaceFor(pr, all),
              readAt,
            }
          })

        const wholeOfRead = (row: PullRequestRow, read: PullRequestRead): WholePullRequest => ({
          row,
          discussions: read.discussions,
          checks: read.checks,
        })

        const byReference = Effect.fn("github.GitHub.byReference")(function* (ask: Ask) {
          const held = yield* heldBy("pull_request", ask, pullRequestOf)
          const showHeld = (one: NonNullable<typeof held>) =>
            Effect.gen(function* () {
              yield* sources.follow(ask)
              return yield* detailOf(yield* heldWhole(one.row), one.fetchedAt)
            })
          // One whose checks run moves without its row: read now.
          if (held !== null && ask.fresh !== true && !isGoing(held.row.pullRequest)) {
            return yield* showHeld(held)
          }
          const now = yield* referenceNow(ask, held?.row ?? null).pipe(
            Effect.mapError(failedOf),
            Effect.result,
          )
          if (now._tag === "Failure") {
            // GitHub is out of reach: the copy, with its time, rather than nothing.
            if (held !== null && now.failure.reason === "unreachable" && ask.fresh !== true) {
              return yield* showHeld(held)
            }
            return yield* now.failure
          }
          if (now.success?._tag !== "PullRequest") return yield* gone()
          // Followed once it was read: a reference to nothing opens nothing.
          yield* sources.follow(ask)
          return yield* detailOf(
            wholeOfRead(now.success.row, now.success.read),
            yield* Clock.currentTimeMillis,
          )
        })

        const commitsOf = Effect.fn("github.GitHub.commitsOf")(function* (row: PullRequestRow) {
          const pr = row.pullRequest
          const held = yield* lazyOf("pull_request", pr.id, "commits", PullRequestCommits)
          if (held !== null) return held
          const github = yield* connection.current
          return yield* reader.commits(github, pr, pr.commits).pipe(Effect.mapError(failedOf))
        })

        const commitsByReference = Effect.fn("github.GitHub.commitsByReference")(function* (
          ref: Reference,
        ) {
          const held = yield* heldBy("pull_request", ref, pullRequestOf)
          if (held !== null) return yield* commitsOf(held.row)
          const now = yield* referenceNow(ref).pipe(Effect.mapError(failedOf))
          return now?._tag === "PullRequest" ? yield* commitsOf(now.row) : yield* gone()
        })

        const wholePullRequest = Effect.fn("github.GitHub.wholePullRequest")(function* (
          row: PullRequestRow,
          fresh: boolean,
        ) {
          const id = row.pullRequest.id
          if (!fresh && Option.isSome(yield* store.get("pull_request", id))) {
            return yield* heldWhole(row)
          }
          const now = yield* idNow(id, row).pipe(Effect.mapError(failedOf))
          return now?._tag === "PullRequest" ? wholeOfRead(now.row, now.read) : yield* gone()
        })

        // ——— An issue ———

        const issueDetailOf = (
          row: IssueRow,
          comments: ReadonlyArray<DiscussionNote> | null,
          readAt: number,
        ): Effect.Effect<IssueDetail> =>
          Effect.gen(function* () {
            const { issue } = row
            const { allowWrites } = yield* settingsNow
            return {
              issue,
              stage: issueStageOf(issue),
              description: row.description,
              descriptionCut: row.descriptionCut,
              comments,
              earlierComments:
                comments === null ? 0 : Math.max(0, issue.commentsCount - comments.length),
              workspace: workspaceFor(issue, yield* workspaces.list),
              writable: allowWrites,
              readAt,
            }
          })

        const issueNow = (now: Extract<ItemNow, { _tag: "Issue" }>) =>
          Effect.flatMap(Clock.currentTimeMillis, (at) =>
            issueDetailOf(now.row, now.read.comments, at),
          )

        const issueByReference = Effect.fn("github.GitHub.issueByReference")(function* (ask: Ask) {
          const held = ask.fresh === true ? null : yield* heldBy("issue", ask, issueOf)
          if (held !== null) {
            yield* sources.follow(ask)
            const comments = yield* lazyOf("issue", held.row.issue.id, "comments", Comments).pipe(
              Effect.orElseSucceed(() => null),
            )
            return yield* issueDetailOf(held.row, comments, held.fetchedAt)
          }
          const now = yield* referenceNow(ask).pipe(Effect.mapError(failedOf))
          if (now?._tag !== "Issue") return yield* gone()
          yield* sources.follow(ask)
          return yield* issueNow(now)
        })

        const wholeIssue = Effect.fn("github.GitHub.wholeIssue")(function* (
          row: IssueRow,
          fresh: boolean,
        ) {
          const id = row.issue.id
          const comments = fresh ? null : yield* lazyOf("issue", id, "comments", Comments)
          if (comments !== null) return { row, comments }
          const now = yield* idNow(id).pipe(Effect.mapError(failedOf))
          return now?._tag === "Issue"
            ? { row: now.row, comments: now.read.comments }
            : yield* gone()
        })

        // ——— What the target kinds and the functions read ———

        const pullRequest = Effect.fn("github.GitHub.pullRequest")(function* (id: string) {
          const held = yield* heldById("pull_request", id, pullRequestOf)
          if (held !== null) return held
          const now = yield* idNow(id).pipe(Effect.mapError(failedOf))
          return now?._tag === "PullRequest" ? now.row : null
        })

        const issue = Effect.fn("github.GitHub.issue")(function* (id: string) {
          const held = yield* heldById("issue", id, issueOf)
          if (held !== null) return held
          const now = yield* idNow(id).pipe(Effect.mapError(failedOf))
          return now?._tag === "Issue" ? now.row : null
        })

        const heldIdOf = Effect.fn("github.GitHub.heldIdOf")(function* (ref: Reference) {
          const pr = yield* heldBy("pull_request", ref, pullRequestOf)
          if (pr !== null) return { kind: "pull_request" as const, id: pr.row.pullRequest.id }
          const one = yield* heldBy("issue", ref, issueOf)
          return one === null ? null : { kind: "issue" as const, id: one.row.issue.id }
        })

        const idOf = Effect.fn("github.GitHub.idOf")(function* (ref: Reference) {
          const held = yield* heldIdOf(ref)
          if (held !== null) return held
          if ((yield* connection.optional) === null) return null
          const now = yield* referenceNow(ref).pipe(
            Effect.mapError(failedOf),
            Effect.catchIf(
              (error) => error.reason === "missing",
              () => Effect.succeed(null),
            ),
          )
          if (now === null) return null
          yield* sources.follow(ref)
          const { kind, id } = subjectOfRow(now.row)
          return { kind, id }
        })

        const found = Effect.fn("github.GitHub.found")(function* (ref: Reference) {
          yield* connection.current
          const one = yield* idOf(ref)
          return one === null ? yield* gone() : { kind: one.kind }
        })

        const current = Effect.fn("github.GitHub.current")(function* <R extends ItemRow>(row: R) {
          const { id, kind } = subjectOfRow(row)
          const now = yield* idNow(id, "pullRequest" in row ? row : null)
          if (now === null || subjectOfRow(now.row).kind !== kind) return yield* gone()
          return now.row as Now<R>
        })

        const files = Effect.fn("github.GitHub.files")(function* (row: PullRequestRow) {
          return yield* reader.files(yield* connection.current, row.pullRequest)
        })

        const hasLabel = Effect.fn("github.GitHub.hasLabel")(function* (
          row: ItemRow,
          name: string,
        ) {
          return yield* reader.hasLabel(
            yield* connection.current,
            subjectOfRow(row).repository,
            name,
          )
        })

        const write = Effect.fn("github.GitHub.write")(function* <A, I>(
          row: ItemRow,
          what: GitHubWrite,
          answer: Schema.Codec<A, I>,
        ) {
          const github = yield* connection.current
          const subject = subjectOfRow(row)
          // Sent once: an unanswered write may have been taken, and is never tried again.
          return yield* sources[subject.kind === "issue" ? "issues" : "synced"].writing(
            subject.kind,
            subject.id,
            reader.write(github, subject, what, answer),
          )
        })

        // ——— My own gestures on an issue ———

        /**
         * The issue `id` as GitHub says it now, or why nothing may be written on it: writes are
         * off, or it is a pull request, which GitHub would close the same way.
         */
        const issueToWrite = (id: string) =>
          Effect.gen(function* () {
            if (!(yield* settingsNow).allowWrites) {
              return yield* new Refused({ message: GitHubMessages.text("write.off") })
            }
            const now = yield* idNow(id).pipe(
              Effect.mapError((error) => new Refused({ message: failedOf(error).message })),
            )
            if (now === null) return yield* new Refused({ message: missing })
            if (now._tag !== "Issue") {
              return yield* new Refused({ message: GitHubMessages.text("issue.notAnIssue") })
            }
            return now
          })

        /** Sends `what` on the issue, then what GitHub says of it once written. */
        const writeOnIssue = <A, I>(
          row: IssueRow,
          what: GitHubWrite,
          answer: Schema.Codec<A, I>,
          refusal: Text,
        ) =>
          Effect.gen(function* () {
            yield* write(row, what, answer).pipe(
              Effect.mapError(
                (error) =>
                  new Refused({
                    message: writeFailedOf(error, "it may have been written", {
                      message: refusal,
                      reason: "",
                    }).message,
                  }),
              ),
            )
            // The lists follow without waiting for their next read.
            yield* Effect.forkIn(sources.issues.refresh(), scope)
            const now = yield* idNow(row.issue.id).pipe(Effect.orElseSucceed(() => null))
            return now?._tag === "Issue"
              ? yield* issueNow(now)
              : yield* issueDetailOf(row, null, yield* Clock.currentTimeMillis)
          })

        const setIssueState = Effect.fn("github.GitHub.setIssueState")(function* (
          id: string,
          to: "open" | CloseReason,
        ) {
          const now = yield* issueToWrite(id)
          const { state, reason } = now.row.issue
          // Done already, from another tab or by someone: nothing to send.
          if (to === "open" ? state === "open" : state === "closed" && reason === to) {
            return yield* issueNow(now)
          }
          return yield* writeOnIssue(
            now.row,
            { _tag: "SetIssueState", to },
            RestUpdated,
            GitHubMessages.text("issue.refused"),
          )
        })

        const addIssueComment = Effect.fn("github.GitHub.addIssueComment")(function* (
          id: string,
          text: string,
        ) {
          const body = text.trim()
          if (body === "") {
            return yield* new Refused({ message: GitHubMessages.text("comment.empty") })
          }
          if (body.length > MAX_COMMENT) {
            return yield* new Refused({ message: GitHubMessages.text("comment.tooLong") })
          }
          const now = yield* issueToWrite(id)
          return yield* writeOnIssue(
            now.row,
            { _tag: "Comment", body },
            RestWritten,
            GitHubMessages.text("comment.refused"),
          )
        })

        // ——— The lists ———

        const filtersOf = (me: string | null) => (pr: PullRequest, stages: ReadonlyArray<string>) =>
          idsOf(filters, pr, stages, me)

        const matches = Effect.fn("github.GitHub.matches")(function* (query: string) {
          const wanted = query.trim().toLowerCase()
          const me = yield* SubscriptionRef.get(sources.me)
          const rows = yield* store.rows({ kind: "pull_request", where: { state: "open" } })
          const items = rows.flatMap((row) => {
            const found = pullRequestOf(row)
            if (found === null) return []
            const pr = found.pullRequest
            const hit = [referenceOf(pr), pr.title, pr.sourceBranch, pr.author].some((text) =>
              text.toLowerCase().includes(wanted),
            )
            return hit ? [itemOf(found, row.fetchedAt, filtersOf(me))] : []
          })
          return items.sort(byActivity).slice(0, MATCHES)
        })

        const configured = Stream.merge(
          Stream.merge(settings.changes, settings.secretsChanges),
          connection.changes,
        ).pipe(Stream.mapEffect(() => connection.optional))

        const rowsOf = (kind: SyncedKind, source: string) =>
          store.watch({ kind, source: { name: source, key: SYNCED_KEY } })

        // The views filter the synced rows here, with the matcher the view editor previews with:
        // a view reads nothing of GitHub.
        const state: Stream.Stream<GitHubState> = Stream.zipLatestAll(
          configured,
          rowsOf("pull_request", "synced"),
          views.changes,
          SubscriptionRef.changes(sources.me),
          filters.changes,
          SubscriptionRef.changes(sources.missed.pull_request),
          sources.synced.statuses,
          pace.limit,
        ).pipe(
          Stream.map(([github, rows, made, me, madeFilters, missed, all, limit]): GitHubState => {
            if (github === null) return { _tag: "NotConfigured" }
            const synced = rows
              .flatMap((row) => {
                const found = pullRequestOf(row)
                return found === null || found.pullRequest.state !== "open"
                  ? []
                  : [itemOf(found, row.fetchedAt, filtersOf(me))]
              })
              .sort(byActivity)
            const status = all.find((one) => one.key === SYNCED_KEY) ?? null
            const fixed = VIEWS.map(
              (view): PullRequestView => ({
                view,
                items: synced.filter((item) => viewOf(item.pullRequest) === view.id),
                status,
              }),
            )
            const custom = made.map(
              (one): PullRequestView => ({
                view: viewInfoOf(one.made),
                items: synced.filter(({ pullRequest: pr }) =>
                  filterMatches(one.filter, subjectOf(pr, stagesOf(pr)), me),
                ),
                status,
              }),
            )
            return {
              _tag: "Ready",
              views: [...fixed, ...custom],
              synced,
              cut: missed.cut,
              refused: missed.refused,
              limit,
              stages: STAGES,
              origin: originOf(github.url),
              customViews: made.map((one) => one.made),
              filters: madeFilters.map((one) => one.made),
              me,
            }
          }),
        )

        const issues: Stream.Stream<IssuesState> = Stream.zipLatestAll(
          configured,
          rowsOf("issue", "issues"),
          SubscriptionRef.changes(sources.missed.issue),
          sources.issues.statuses,
          pace.limit,
        ).pipe(
          Stream.map(([github, rows, missed, all, limit]): IssuesState => {
            if (github === null) return { _tag: "NotConfigured" }
            return {
              _tag: "Ready",
              items: rows
                .flatMap((row) => {
                  const found = issueOf(row)
                  return found === null || found.issue.state !== "open"
                    ? []
                    : [issueItemOf(found, row.fetchedAt)]
                })
                .sort(byIssueActivity),
              status: all.find((one) => one.key === SYNCED_KEY) ?? null,
              cut: missed.cut,
              limit,
              origin: originOf(github.url),
            }
          }),
        )

        return GitHub.of({
          state,
          issues,
          byReference,
          issueByReference,
          found,
          commitsByReference,
          matches,
          pullRequest,
          issue,
          idOf,
          heldIdOf,
          wholePullRequest,
          wholeIssue,
          commitsOf,
          current,
          files,
          hasLabel,
          write,
          setIssueState,
          addIssueComment,
        })
      }),
    )
}

/** The row of the same kind as `R`. */
type Now<R extends ItemRow> = R extends PullRequestRow ? PullRequestRow : IssueRow

/** What GitHub says now, as a row and as it was read. */
type ItemNow =
  | { readonly _tag: "PullRequest"; readonly row: PullRequestRow; readonly read: PullRequestRead }
  | { readonly _tag: "Issue"; readonly row: IssueRow; readonly read: IssueRead }
