import { fileURLToPath } from "node:url"
import {
  coreClient,
  HeldSessions,
  pluginClient,
  TestApp,
  textKeyOf,
  until,
} from "@daive/sandbox/testing"
import {
  Allow,
  type CatalogSnapshot,
  type ConfirmWait,
  Deny,
  dataSourceId,
  isEnded,
  ME_GRANT,
  type OperationPreview,
  plan,
  type Run,
  type Session,
  type SessionEntry,
  subjectKey,
  type TargetLookup,
  type TargetRef,
  type Text,
  WORKSPACE_KIND,
  type Workspace,
} from "@daive/sdk/contracts"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import { Effect, FileSystem, Option, Redacted, Stream, SubscriptionRef } from "effect"
import { pipelineFails, pipelinePasses } from "../src/sandbox/cues.ts"
import { FAKE_TOKEN } from "../src/sandbox/world.ts"
import type { GitLabState } from "../src/shared/index.ts"
import { GitLabPlugin } from "../src/shared/plugin.ts"
import { fakeGitLab } from "./fakeGitLab.ts"

/**
 * The merge request kind, its two operations, through the real app and a scripted Claude Code
 * that calls their session tools, and its functions, called by the action of a test plugin as the
 * code I write calls them, against the fake GitLab. Never a real instance.
 */

/** The plugin's folder, as a project lists it; also where the scripted sessions run. */
const PLUGIN = fileURLToPath(new URL("..", import.meta.url))
/** A plugin whose action calls a function of GitLab, asking me or approved beforehand. */
const CALLER = fileURLToPath(new URL("./fixtures/caller", import.meta.url))

const SYNCED = dataSourceId("gitlab", "synced", "all")
const KIND = "gitlab.merge_request"
/** `team/api!42`, mine, by GitLab's global id. */
const MR_42 = { kind: KIND, id: "1042" }

/** The comments of a review: one on a line, one posted already, one on the merge request. */
const COMMENTS = [
  { id: "1", body: "Thanks @alice, this retry loops.", file: "src/file-1.js", line: 2 },
  { id: "2", body: "Posted already.", url: "http://127.0.0.1/x#note_1" },
  { id: "3", body: "/approve once it is green." },
]

/** Exactly what GitLab gets of `COMMENTS`, as the card shows it: mentions and actions escaped. */
const PREVIEW =
  "`src/file-1.js:2`\n\nThanks \\@alice, this retry loops.\n\n---\n\n\\/approve once it is green."

const callReview = (comments: unknown) =>
  `call gitlab_post_review ${JSON.stringify({ target: "team/api!42", comments })}`

const mineOf = (state: GitLabState) =>
  state._tag === "Ready" ? (state.views.find((one) => one.view.id === "mine")?.items ?? []) : []

/** Connects the plugin to the fake (writes allowed or not), and waits until `team/api!42` is a target. */
const connect = (url: string, allowWrites: boolean) =>
  Effect.gen(function* () {
    const core = yield* coreClient
    yield* core.SetPluginSettings({ plugin: "gitlab", values: { url, allowWrites } })
    yield* core.SetPluginSecret({
      plugin: "gitlab",
      name: "token",
      value: Redacted.make(FAKE_TOKEN),
    })
    const gitlab = yield* pluginClient(GitLabPlugin)
    yield* until(gitlab.WatchMergeRequestViews(), (state) => mineOf(state).length > 0)
    yield* until(core.WatchTargets({ refs: [MR_42] }), (all: ReadonlyArray<TargetLookup>) =>
      all.every((one) => one._tag === "Found"),
    )
  })

/**
 * A scripted session in the plugin's folder, in the mode that allows the most, that names the
 * write (as an action's tools do): a read is given to every session, a write only when named.
 */
const session = Effect.gen(function* () {
  const { id } = yield* (yield* HeldSessions).create({
    grant: ME_GRANT,
    cwd: PLUGIN,
    permissionMode: "auto",
    tools: ["gitlab_post_review"],
  })
  return id
})

/** The entries of a conversation up to the end of its `turns`-th turn, one line each. */
const conversation = <E, R>(watch: Stream.Stream<SessionEntry, E, R>, turns = 1) => {
  let finished = 0
  return watch.pipe(
    Stream.takeUntil(({ event }) => event._tag === "TurnFinished" && ++finished === turns),
    Stream.map(({ event }) =>
      "text" in event
        ? `${event._tag}: ${typeof event.text === "string" ? event.text : JSON.stringify(event.text)}`
        : event._tag,
    ),
    Stream.runCollect,
    Effect.map((entries) => [...entries]),
    Effect.timeout("20 seconds"),
  )
}

/** The request the session `id` waits on. */
const waitingOn = (id: string) =>
  Effect.gen(function* () {
    const core = yield* coreClient
    const all = yield* until(core.WatchSessions(), (all: ReadonlyArray<Session>) =>
      all.some((one) => one.id === id && one.pending.length > 0),
    )
    const [request] = all.find((one) => one.id === id)?.pending ?? []
    if (request === undefined) return yield* Effect.die("The session asks nothing.")
    return request
  })

const hasGitLab = (snapshot: CatalogSnapshot) =>
  snapshot.targetKinds.some((kind) => kind.kind === KIND) &&
  snapshot.operations.filter((one) => one.plugin === "gitlab").length === 2

describe("the merge request kind of the catalog", () => {
  it.live("is listed with its fields, its stages and the event a rule fires on", () =>
    Effect.gen(function* () {
      const fake = yield* fakeGitLab
      yield* connect(fake.url, false)
      const core = yield* coreClient
      const snapshot = yield* until(core.WatchCatalog(), hasGitLab)
      const kind = snapshot.targetKinds.find((one) => one.kind === KIND)
      assert.strictEqual(kind?.plugin, "gitlab")
      assert.isTrue(kind?.hasBranch)
      assert.isTrue(kind?.parses)
      const fields = new Map(kind?.fields.map((one) => [one.name, one.lazy]))
      for (const name of ["source_branch", "target_branch", "iid", "project", "pipeline"]) {
        assert.strictEqual(fields.get(name), false, name)
      }
      for (const name of ["description", "unresolved_threads", "failed_jobs"]) {
        assert.strictEqual(fields.get(name), true, name)
      }
      // The stages a template recommends its agent at.
      const stages = kind?.stages.map((one) => one.id) ?? []
      for (const stage of ["pipelineFailed", "threads", "conflicts"]) assert.include(stages, stage)
      assert.strictEqual(kind?.stages.find((one) => one.id === "ready")?.trait, "readyToMerge")
      // "Pipeline finishes": an event of the kind, narrowed by its pipeline.
      const finished = kind?.events.find(
        (one) => one.name === "gitlab.merge_request.pipelineFinished",
      )
      assert.deepStrictEqual(finished?.data.record, {
        pipeline: { choice: ["success", "failed", "canceled"] },
      })
      // Every write asks; a read does not.
      assert.deepStrictEqual(
        snapshot.operations
          .filter((one) => one.plugin === "gitlab")
          .map((one) => [one.id, one.kind, one.effect, one.confirm])
          .sort(),
        [
          ["gitlab.post_review", KIND, "write", true],
          ["gitlab.read_merge_request", KIND, "read", false],
        ],
      )

      // A synced merge request is a target, with its stages and its values.
      const [found] = yield* core.ListTargets({ refs: [MR_42] })
      assert.strictEqual(found?._tag, "Found")
      if (found?._tag !== "Found") return
      assert.strictEqual(found.snapshot.label, "team/api!42")
      assert.strictEqual(found.snapshot.values.source_branch, "fix-login-redirect")
      assert.strictEqual(found.snapshot.values.target_branch, "main")

      // Its lazy fields, read on demand from what the store keeps.
      const reads = yield* core.ListLaunchReads({
        reads: ["description", "unresolved_threads", "failed_jobs"].map((field) => ({
          _tag: "Field" as const,
          target: MR_42,
          field,
        })),
      })
      assert.deepStrictEqual(
        reads.map((one) => one.state._tag),
        ["Done", "Done", "Done"],
      )
      assert.notInclude(JSON.stringify(reads), FAKE_TOKEN)
    }).pipe(Effect.provide(TestApp({ plugins: [PLUGIN] })), Effect.scoped),
  )

  it.live("resolves a merge request the sync does not hold, opened by its reference", () =>
    Effect.gen(function* () {
      const fake = yield* fakeGitLab
      yield* connect(fake.url, false)
      const core = yield* coreClient
      // Someone else's, that no sync query keeps.
      const parsed = yield* core.ListParsedTargets({ text: "team/api!51" })
      assert.deepStrictEqual(
        parsed.map((one) => one.ref),
        [{ kind: KIND, id: "1051" }],
      )
      const [found] = yield* core.ListTargets({ refs: [{ kind: KIND, id: "1051" }] })
      assert.strictEqual(found?._tag === "Found" && found.snapshot.label, "team/api!51")
      assert.deepStrictEqual(yield* core.ListParsedTargets({ text: "team/api!999" }), [])
      // GitLab reads no merge request by its global id: one never met is gone.
      const [gone] = yield* core.ListTargets({ refs: [{ kind: KIND, id: "9999" }] })
      assert.strictEqual(gone?._tag === "Gone" && textKeyOf(gone.reason), "gitlab.kind.missing")
    }).pipe(Effect.provide(TestApp({ plugins: [PLUGIN] })), Effect.scoped),
  )
})

describe("gitlab_read_merge_request, called by a session", () => {
  it.live("reads at once, as Markdown fenced for the model, never the token", () =>
    Effect.gen(function* () {
      const fake = yield* fakeGitLab
      yield* fake.change((world, now) => pipelineFails(world, now))
      yield* connect(fake.url, false)
      const core = yield* coreClient
      const id = yield* session
      yield* core.SendToSession({
        id,
        text: 'call gitlab_read_merge_request {"target":"team/api!42"}',
      })
      const said = (yield* conversation(core.WatchSession({ id }))).join("\n")
      assert.include(said, "# Merge request team/api!42")
      assert.include(said, "Failed jobs of the head pipeline")
      assert.include(said, "fix-login-redirect")
      assert.notInclude(said, FAKE_TOKEN)
      // A read writes nothing.
      assert.deepStrictEqual(fake.writes, [])
    }).pipe(Effect.provide(TestApp({ plugins: [PLUGIN] })), Effect.scoped),
  )
})

describe("gitlab_post_review, called by a session", () => {
  it.live("is refused before any card while writes are off, and nothing leaves", () =>
    Effect.gen(function* () {
      const fake = yield* fakeGitLab
      yield* connect(fake.url, false)
      const core = yield* coreClient
      const id = yield* session
      yield* core.SendToSession({ id, text: callReview(COMMENTS) })
      const said = (yield* conversation(core.WatchSession({ id }))).join("\n")
      assert.include(said, "Daive may not write on GitLab")
      const sessions = yield* core
        .WatchSessions()
        .pipe(Stream.runHead, Effect.map(Option.getOrThrow))
      assert.deepStrictEqual(sessions.find((one) => one.id === id)?.pending, [])
      assert.deepStrictEqual(fake.writes, [])
      assert.isFalse(fake.requests.some((one) => one.method !== "GET"))
    }).pipe(Effect.provide(TestApp({ plugins: [PLUGIN] })), Effect.scoped),
  )

  it.live(
    "asks with each comment exactly as it leaves; denied it writes nothing, allowed it posts once, quietly",
    () =>
      Effect.gen(function* () {
        const fake = yield* fakeGitLab
        yield* connect(fake.url, true)
        const core = yield* coreClient
        const id = yield* session

        // Even in the mode that allows the most, it asks, on what leaves.
        yield* core.SendToSession({ id, text: callReview(COMMENTS) })
        const request = yield* waitingOn(id)
        assert.strictEqual(request.tool, "mcp__daive__gitlab_post_review")
        assert.deepStrictEqual(request.grants, [])
        assert.strictEqual(request.preview?.operation, "gitlab.post_review")
        assert.deepStrictEqual(request.preview?.target, { ...MR_42, label: "team/api!42" })
        assert.strictEqual(request.preview?.text, PREVIEW)
        assert.deepStrictEqual(
          request.preview?.facts.map((fact) => [textKeyOf(fact.label), fact.value]),
          [
            ["gitlab.review.fact.count", "2"],
            ["gitlab.review.fact.alreadyPosted", "1"],
          ],
        )
        assert.notInclude(JSON.stringify(request), FAKE_TOKEN)

        // Denied: nothing leaves.
        yield* core.AnswerPermission({
          id,
          requestId: request.id,
          decision: new Deny({ reason: "" }),
        })
        yield* conversation(core.WatchSession({ id }))
        assert.deepStrictEqual(fake.writes, [])
        assert.isFalse(fake.requests.some((one) => one.method !== "GET"))

        // Allowed, even "always": this call alone, each comment posted once, as shown.
        yield* core.SendToSession({ id, text: callReview(COMMENTS) })
        const again = yield* waitingOn(id)
        assert.notStrictEqual(again.id, request.id)
        yield* core.AnswerPermission({
          id,
          requestId: again.id,
          decision: new Allow({ always: true }),
        })
        const said = (yield* conversation(core.WatchSession({ id }), 2)).join("\n")
        assert.include(said, '"posted"')
        assert.match(said, /merge_requests\/42#note_\d+/)
        assert.deepStrictEqual(
          fake.writes.map((one) => [one.kind, one.entity?.id]),
          [
            ["merge_request.discussion", "1042"],
            ["merge_request.discussion", "1042"],
          ],
        )
        assert.strictEqual(fake.requests.filter((one) => one.method === "POST").length, 2)
        const [onLine, general] = fake.writes.map((one) => one.body as Record<string, unknown>)
        assert.strictEqual(onLine?.body, "Thanks \\@alice, this retry loops.")
        assert.deepInclude(onLine?.position as object, { new_path: "src/file-1.js", new_line: 2 })
        assert.deepStrictEqual(general, { body: "\\/approve once it is green." })

        // The next call asks again.
        yield* core.SendToSession({ id, text: callReview(COMMENTS) })
        const third = yield* waitingOn(id)
        assert.notStrictEqual(third.id, again.id)
        yield* core.AnswerPermission({
          id,
          requestId: third.id,
          decision: new Deny({ reason: "" }),
        })
        yield* conversation(core.WatchSession({ id }), 3)
        assert.strictEqual(fake.writes.length, 2)

        // What the read after the post finds changed on it is Daive's own: recorded as such, told
        // to nobody (its pipeline failing meanwhile included).
        yield* fake.change((world, now) => pipelineFails(world, now))
        yield* core.RefreshDataSource({ id: SYNCED })
        const ours = yield* until(core.WatchEvents({ filter: { entity: MR_42 } }), (view) =>
          view.events.some((one) => one.name === "gitlab.merge_request.pipelineFailed"),
        )
        const failed = ours.events.find((one) => one.name === "gitlab.merge_request.pipelineFailed")
        assert.deepStrictEqual(failed?.scope, { byDaive: true })
        // Once that read is in, the mark is gone: the next change tells.
        yield* fake.change((world, now) => pipelinePasses(world, now))
        yield* core.RefreshDataSource({ id: SYNCED })
        const told = yield* until(core.WatchNotifications(), (all) =>
          all.some((one) => one.source === "gitlab" && one.kind === "pipelinePassed"),
        )
        assert.isFalse(told.some((one) => one.source === "gitlab" && one.kind === "pipelineFailed"))
        assert.notInclude(JSON.stringify(told), FAKE_TOKEN)
      }).pipe(Effect.provide(TestApp({ plugins: [PLUGIN] })), Effect.scoped),
  )

  it.live("says a token that may not write, sends nothing again, and never names the token", () =>
    Effect.gen(function* () {
      const fake = yield* fakeGitLab
      yield* connect(fake.url, true)
      const core = yield* coreClient
      // The connection test says whether a review can be posted.
      const can = yield* core.CheckPluginSettings({ plugin: "gitlab" })
      assert.strictEqual(textKeyOf(can.summary), "gitlab.check.canWrite")
      // The token may read only: GitLab answers 403 to a post.
      yield* fake.change((world) => ({ ...world, scopes: ["read_api"] }))
      const cannot = yield* core.CheckPluginSettings({ plugin: "gitlab" })
      assert.strictEqual(textKeyOf(cannot.summary), "gitlab.check.readOnlyWrites")
      const id = yield* session
      yield* core.SendToSession({ id, text: callReview([{ id: "1", body: "One." }]) })
      const request = yield* waitingOn(id)
      yield* core.AnswerPermission({
        id,
        requestId: request.id,
        decision: new Allow({ always: false }),
      })
      const said = (yield* conversation(core.WatchSession({ id }))).join("\n")
      assert.include(said, "it needs the `api` scope")
      assert.notInclude(said, FAKE_TOKEN)

      // GitLab does not answer: the post may have been taken, and is never sent twice.
      yield* fake.change((world) => ({ ...world, scopes: ["read_api", "api"], down: true }))
      yield* core.SendToSession({ id, text: callReview([{ id: "1", body: "One." }]) })
      const again = yield* waitingOn(id)
      yield* core.AnswerPermission({
        id,
        requestId: again.id,
        decision: new Allow({ always: false }),
      })
      const unanswered = (yield* conversation(core.WatchSession({ id }), 2)).join("\n")
      assert.include(unanswered, "the comment may have been posted")
      assert.strictEqual(fake.requests.filter((one) => one.method === "POST").length, 2)
      assert.deepStrictEqual(fake.writes, [])
    }).pipe(Effect.provide(TestApp({ plugins: [PLUGIN] })), Effect.scoped),
  )
})

// ——— The functions, called by an action as the code I write calls them ———

/** `team/api!38`, mine, with manual jobs; `team/api!41`, mine, with threads and a comment. */
const MR_38 = { kind: KIND, id: "1038" }
const MR_41 = { kind: KIND, id: "1041" }

type Core = Effect.Success<typeof coreClient>
type Fake = Effect.Success<typeof fakeGitLab>

interface Caller {
  readonly core: Core
  readonly fake: Fake
  readonly workspace: string
}

/** What the caller's run says came back: the outputs and the card I said yes to, or why not. */
interface Result {
  readonly outputs?: Readonly<Record<string, unknown>>
  readonly preview?: OperationPreview | null
  readonly failed?: { readonly message: Text; readonly reason: string; readonly partial?: unknown }
  readonly cancelled?: boolean
}

/**
 * The real app with GitLab and the caller on a temporary home, connected to the fake (writes
 * allowed or not), and a folder `api` of the home added as a workspace, for the caller's runs.
 */
const withCaller = <A, E, R>(allowWrites: boolean, test: (ctx: Caller) => Effect.Effect<A, E, R>) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const root = yield* fs.realPath(yield* fs.makeTempDirectoryScoped({ prefix: "G-" }))
    const home = `${root}/home`
    yield* fs.makeDirectory(`${home}/user-home/api`, { recursive: true })
    return yield* Effect.gen(function* () {
      const fake = yield* fakeGitLab
      yield* connect(fake.url, allowWrites)
      const core = yield* coreClient
      const { id } = yield* core.AddWorkspace({ path: "~/api" })
      yield* until(core.WatchWorkspaces(), (all: ReadonlyArray<Workspace>) =>
        all.some((one) => one.id === id),
      )
      yield* until(
        core.WatchTargets({ refs: [MR_38, MR_41] }),
        (all: ReadonlyArray<TargetLookup>) => all.every((one) => one._tag === "Found"),
      )
      return yield* test({ core, fake, workspace: id })
    }).pipe(Effect.provide(TestApp({ home, plugins: [PLUGIN, CALLER] })))
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer))

/**
 * Launches the caller's `definition` (`asked`, or `approved`: its writes approved beforehand), as
 * the dialog would: it calls `gitlab.<name>` on `target` with `inputs`. Gives its run.
 */
const launch = (
  ctx: Caller,
  definition: "asked" | "approved",
  name: string,
  inputs: Readonly<Record<string, unknown>>,
  target: TargetRef | null,
) =>
  Effect.gen(function* () {
    const { core } = ctx
    const subject = `caller:${definition}`
    const snapshot = yield* until(core.WatchCatalog(), (it: CatalogSnapshot) =>
      it.launchables.some((one) => subjectKey(one.subject) === subject),
    )
    const launchable = snapshot.launchables.find((one) => subjectKey(one.subject) === subject)
    if (launchable === undefined) return yield* Effect.die("no caller")
    const found = yield* core.ListTargets({ refs: [{ kind: WORKSPACE_KIND, id: ctx.workspace }] })
    const workspaces = yield* until(core.WatchWorkspaces(), () => true)
    const planned = plan({
      launchable,
      targets: found.flatMap((it: TargetLookup) => (it._tag === "Found" ? [it.snapshot] : [])),
      kinds: snapshot.targetKinds,
      workspaces,
      reads: {},
      choices: {
        inputs: {
          function: `gitlab.${name}`,
          target: target?.id ?? "none",
          inputs: JSON.stringify(inputs),
        },
        workspace: null,
      },
    })
    if (planned.request === null) return yield* Effect.die(JSON.stringify(planned.needs))
    const { run } = yield* core.Launch({ request: planned.request })
    return run.id
  })

const confirmOf = (run: Run): ConfirmWait | undefined =>
  run.waits.find((wait): wait is ConfirmWait => wait._tag === "Confirm")

/** The run `id` once it waits on a card, or ended. */
const cardOrEnd = (ctx: Caller, id: string) =>
  until(
    ctx.core.WatchRun({ id }),
    (run: Run) => confirmOf(run) !== undefined || isEnded(run.status),
  )

/** What came back to the run `id`, once it ended. */
const resultOf = (ctx: Caller, id: string) =>
  Effect.map(
    until(ctx.core.WatchRun({ id }), (run: Run) => isEnded(run.status)),
    (run): Result => {
      assert.strictEqual(run.status, "succeeded", JSON.stringify(run.error))
      return JSON.parse(String(run.outputs.result)) as Result
    },
  )

/** `gitlab.<name>` called on `target` by an action whose writes I approved beforehand. */
const call = (
  ctx: Caller,
  name: string,
  inputs: Readonly<Record<string, unknown>> = {},
  target: TargetRef | null = MR_42,
) => Effect.flatMap(launch(ctx, "approved", name, inputs, target), (id) => resultOf(ctx, id))

/** The key of the sentence a call failed with; `null` when it did not. */
const failedWith = (result: Result) => textKeyOf(result.failed?.message)

/** What the fake took, by kind. */
const kindsOf = (fake: Fake) => fake.writes.map((one) => one.kind)

/** The writes of the catalog's functions, and its reads. */
const WRITES = [
  "add_labels",
  "add_reviewers",
  "approve",
  "draft_review",
  "play_job",
  "post_comment",
  "post_review",
  "remove_labels",
  "resolve_discussion",
  "retry_job",
  "update_description",
]
const READS = [
  "find_merge_request",
  "get_child_pipeline",
  "get_diff",
  "get_merge_request",
  "get_pipeline",
  "list_discussions",
]

describe("the functions of the merge request kind, called by an action", () => {
  it.live("are listed: each write asks every time it is not approved, each read never", () =>
    withCaller(false, (ctx) =>
      Effect.gen(function* () {
        const snapshot = yield* until(ctx.core.WatchCatalog(), (it: CatalogSnapshot) =>
          it.functions.some((one) => one.id === "gitlab.approve"),
        )
        const mine = snapshot.functions.filter((one) => one.plugin === "gitlab")
        assert.deepStrictEqual(mine.map((one) => one.id.replace("gitlab.", "")).sort(), [
          ...[...READS, ...WRITES].sort(),
        ])
        for (const one of mine) {
          assert.strictEqual(one.kind, KIND, one.id)
          const write = WRITES.includes(one.id.replace("gitlab.", ""))
          assert.strictEqual(one.effect, write ? "write" : "read", one.id)
          assert.strictEqual(one.confirm, write, one.id)
          assert.isAbove(one.description.length, 40, one.id)
        }
        // The operations of the sessions stay the two of them.
        assert.deepStrictEqual(
          snapshot.operations
            .filter((one) => one.plugin === "gitlab")
            .map((one) => one.id)
            .sort(),
          ["gitlab.post_review", "gitlab.read_merge_request"],
        )
      }),
    ),
  )

  it.live(
    "read the merge request, its discussions, its diff and its pipeline, and write nothing",
    () =>
      withCaller(false, (ctx) =>
        Effect.gen(function* () {
          const read = yield* call(ctx, "get_merge_request")
          assert.deepInclude(read.outputs, {
            title: "Fix login redirect",
            state: "opened",
            draft: false,
            source_branch: "fix-login-redirect",
            target_branch: "main",
            pipeline: "running",
            reference: "team/api!42",
            labels: [],
            reviewers: [],
          })
          assert.match(String(read.outputs?.sha), /^[0-9a-f]{7,}$/)
          assert.isNull(read.preview)
          // Fresh, what GitLab says now.
          yield* ctx.fake.change((world) => ({
            ...world,
            mergeRequests: world.mergeRequests.map((one) =>
              one.id === 1042 ? { ...one, title: "Fix the login redirect" } : one,
            ),
          }))
          const fresh = yield* call(ctx, "get_merge_request", { fresh: true })
          assert.strictEqual(fresh.outputs?.title, "Fix the login redirect")

          const all = yield* call(ctx, "list_discussions", {}, MR_41)
          const open = yield* call(ctx, "list_discussions", { unresolved: true }, MR_41)
          const ids = (result: Result) =>
            ((result.outputs?.discussions ?? []) as ReadonlyArray<{ readonly id: string }>).map(
              (one) => one.id,
            )
          assert.includeMembers(ids(all), ["d7003", "d7004", "d7012"])
          assert.notInclude(ids(all), "d7011")
          assert.sameMembers(ids(open), ["d7003", "d7004"])
          const notes = open.outputs?.notes as ReadonlyArray<Readonly<Record<string, unknown>>>
          assert.deepInclude(notes, {
            discussion: "d7003",
            author: "bob",
            body: "This loads every order before cutting the page: can it ask the database for one page?",
            created_at: notes.find((one) => one.discussion === "d7003")?.created_at,
          })

          const diff = yield* call(ctx, "get_diff")
          const files = diff.outputs?.files as ReadonlyArray<Readonly<Record<string, unknown>>>
          assert.deepStrictEqual(
            files.map((one) => [one.path, one.old_path, one.change]),
            [1, 2, 3, 4].map((n) => [`src/file-${n}.js`, null, "modified"]),
          )
          assert.match(
            String(diff.outputs?.diff),
            /^diff --git a\/src\/file-1\.js b\/src\/file-1\.js\n/,
          )
          assert.isFalse(diff.outputs?.cut)
          assert.strictEqual(diff.outputs?.sha, read.outputs?.sha)
          const one = yield* call(ctx, "get_diff", { paths: ["src/file-2.js"] })
          assert.lengthOf(one.outputs?.files as ReadonlyArray<unknown>, 1)
          assert.notInclude(String(one.outputs?.diff), "file-1.js")

          const pipeline = yield* call(ctx, "get_pipeline", {}, MR_38)
          assert.strictEqual(pipeline.outputs?.status, "success")
          const jobs = pipeline.outputs?.jobs as ReadonlyArray<Readonly<Record<string, unknown>>>
          assert.deepStrictEqual(
            jobs.map((one) => [one.id, one.name, one.stage, one.status]),
            [
              [6201, "build", "build", "success"],
              [6202, "smoke", "test", "success"],
              [6203, "deploy-review", "deploy", "manual"],
              [6204, "smoke", "deploy", "manual"],
              [6205, "review-app", "deploy", "manual"],
            ],
          )
          assert.deepStrictEqual(
            ctx.fake.writes.map(({ kind, entity, body }) => ({ kind, mr: entity?.id, body })),
            [],
          )
          assert.isFalse(ctx.fake.requests.some((one) => one.method !== "GET"))
        }),
      ),
  )

  it.live("refuse every write while writes are off: before any card, and approved", () =>
    withCaller(false, (ctx) =>
      Effect.gen(function* () {
        const asked = yield* launch(ctx, "asked", "add_labels", { labels: ["docs"] }, MR_42)
        const run = yield* cardOrEnd(ctx, asked)
        assert.isUndefined(confirmOf(run))
        assert.strictEqual(failedWith(yield* resultOf(ctx, asked)), "gitlab.write.off")
        const calls: ReadonlyArray<
          readonly [string, Readonly<Record<string, unknown>>, TargetRef]
        > = [
          ["add_labels", { labels: ["docs"] }, MR_42],
          ["remove_labels", { labels: ["docs"] }, MR_42],
          ["add_reviewers", { reviewers: ["alice"] }, MR_42],
          ["post_comment", { body: "Ok." }, MR_42],
          ["draft_review", { comments: [{ id: "1", body: "Ok." }] }, MR_42],
          ["post_review", { comments: [{ id: "1", body: "Ok." }] }, MR_42],
          ["resolve_discussion", { discussion: "d7003" }, MR_41],
          ["update_description", { description: "New." }, MR_42],
          ["play_job", { job: "deploy-review" }, MR_38],
          ["retry_job", { job: "build" }, MR_38],
          ["approve", {}, MR_42],
        ]
        for (const [name, inputs, target] of calls) {
          const result = yield* call(ctx, name, inputs, target)
          assert.strictEqual(failedWith(result), "gitlab.write.off", name)
        }
        assert.deepStrictEqual(ctx.fake.writes, [])
        assert.isFalse(ctx.fake.requests.some((one) => one.method !== "GET"))
      }),
    ),
  )

  it.live("ask with exactly what leaves: denied nothing leaves, allowed it leaves once", () =>
    withCaller(true, (ctx) =>
      Effect.gen(function* () {
        const denied = yield* launch(
          ctx,
          "asked",
          "post_comment",
          { body: "cc @alice\n/merge" },
          MR_42,
        )
        const card = confirmOf(yield* cardOrEnd(ctx, denied))
        if (card === undefined) return yield* Effect.die("no card")
        assert.strictEqual(card.preview.operation, "gitlab.post_comment")
        assert.strictEqual(card.preview.text, "cc \\@alice\n\\/merge")
        yield* ctx.core.AnswerWait({
          run: denied,
          wait: card.id,
          answer: { _tag: "Confirm", allow: false },
        })
        assert.isTrue((yield* resultOf(ctx, denied)).cancelled)
        assert.deepStrictEqual(ctx.fake.writes, [])

        const allowed = yield* launch(
          ctx,
          "asked",
          "add_labels",
          { labels: ["docs", "backend"] },
          MR_42,
        )
        const labels = confirmOf(yield* cardOrEnd(ctx, allowed))
        if (labels === undefined) return yield* Effect.die("no card")
        assert.deepStrictEqual(
          labels.preview.facts.map((one) => [textKeyOf(one.label), one.value]),
          [["gitlab.labels.fact.add", "docs, backend"]],
        )
        yield* ctx.core.AnswerWait({
          run: allowed,
          wait: labels.id,
          answer: { _tag: "Confirm", allow: true },
        })
        const result = yield* resultOf(ctx, allowed)
        assert.sameMembers(result.outputs?.labels as Array<string>, ["docs", "backend"])
        assert.strictEqual(result.preview?.operation, "gitlab.add_labels")
        assert.deepStrictEqual(
          ctx.fake.writes.map(({ kind, entity, body }) => ({ kind, mr: entity?.id, body })),
          [{ kind: "merge_request.update", mr: "1042", body: { add_labels: "docs,backend" } }],
        )
      }),
    ),
  )

  it.live("label and ask for reviewers: only what GitLab has, as GitLab keeps it", () =>
    withCaller(true, (ctx) =>
      Effect.gen(function* () {
        const added = yield* call(ctx, "add_labels", { labels: ["frontend"] }, MR_38)
        assert.sameMembers(added.outputs?.labels as Array<string>, ["RFR", "backend", "frontend"])
        const removed = yield* call(ctx, "remove_labels", { labels: ["RFR"] }, MR_38)
        assert.sameMembers(removed.outputs?.labels as Array<string>, ["backend", "frontend"])
        // A label the project lacks, one a comma would split: refused, naming it, nothing sent.
        const unknown = yield* call(ctx, "add_labels", { labels: ["frontend", "nope"] }, MR_38)
        assert.strictEqual(failedWith(unknown), "gitlab.labels.unknown")
        assert.deepStrictEqual(
          (unknown.failed?.message as { params?: unknown } | undefined)?.params,
          {
            label: "nope",
          },
        )
        const comma = yield* call(ctx, "add_labels", { labels: ["docs,merge-now"] }, MR_38)
        assert.strictEqual(failedWith(comma), "gitlab.labels.invalid")
        assert.strictEqual(
          failedWith(yield* call(ctx, "add_labels", { labels: [] }, MR_38)),
          "gitlab.labels.none",
        )

        // Reviewers: added to those of now, read again just before.
        const reviewers = yield* call(ctx, "add_reviewers", { reviewers: ["@bob"] }, MR_38)
        assert.deepStrictEqual(reviewers.outputs?.reviewers, ["alice", "bob"])
        const stranger = yield* call(ctx, "add_reviewers", { reviewers: ["bob", "zed"] }, MR_42)
        assert.strictEqual(failedWith(stranger), "gitlab.reviewers.unknown")
        assert.strictEqual(
          failedWith(yield* call(ctx, "add_reviewers", { reviewers: ["../admin"] }, MR_42)),
          "gitlab.reviewers.invalid",
        )
        // A tier that keeps one reviewer: the output says the one GitLab kept.
        yield* ctx.fake.change((world) => ({ ...world, singleReviewer: true }))
        const one = yield* call(ctx, "add_reviewers", { reviewers: ["alice", "bob"] }, MR_42)
        assert.deepStrictEqual(one.outputs?.reviewers, ["alice"])

        assert.deepStrictEqual(kindsOf(ctx.fake), [
          "merge_request.update",
          "merge_request.update",
          "merge_request.update",
          "merge_request.update",
        ])
        const bodies = ctx.fake.writes.map((one) => one.body as Readonly<Record<string, unknown>>)
        assert.deepStrictEqual(bodies.slice(0, 2), [
          { add_labels: "frontend" },
          { remove_labels: "RFR" },
        ])
        // Alice, who was, and Bob; then Alice and Bob on !42, which had none.
        const ids = bodies.slice(2).map((body) => body.reviewer_ids as ReadonlyArray<number>)
        assert.deepStrictEqual(
          ids.map((one) => one.length),
          [2, 2],
        )
        assert.deepStrictEqual(ids[0], ids[1])
      }),
    ),
  )

  it.live("comment, reply, draft, and resolve: in this merge request's discussions only", () =>
    withCaller(true, (ctx) =>
      Effect.gen(function* () {
        const note = yield* call(ctx, "post_comment", { body: "Thanks @alice\n/approve" }, MR_41)
        assert.match(String(note.outputs?.url), /#note_\d+$/)
        const reply = yield* call(
          ctx,
          "post_comment",
          { body: "Done.", discussion: "d7004" },
          MR_41,
        )
        assert.match(String(reply.outputs?.url), /#note_\d+$/)
        // A discussion of another merge request: refused, nothing sent.
        const elsewhere = yield* call(
          ctx,
          "post_comment",
          { body: "Done.", discussion: "d7001" },
          MR_41,
        )
        assert.strictEqual(failedWith(elsewhere), "gitlab.discussion.notHere")
        assert.strictEqual(
          failedWith(yield* call(ctx, "post_comment", { body: " " }, MR_41)),
          "gitlab.comment.empty",
        )

        const resolved = yield* call(ctx, "resolve_discussion", { discussion: "d7004" }, MR_41)
        assert.deepStrictEqual(resolved.outputs, { resolved: true })
        const reopened = yield* call(
          ctx,
          "resolve_discussion",
          { discussion: "d7012", resolved: false },
          MR_41,
        )
        assert.deepStrictEqual(reopened.outputs, { resolved: false })
        // A comment is no thread.
        const comment = yield* call(ctx, "resolve_discussion", { discussion: "c7010" }, MR_41)
        assert.strictEqual(failedWith(comment), "gitlab.discussion.notResolvable")
        const other = yield* call(ctx, "resolve_discussion", { discussion: "d7001" }, MR_41)
        assert.strictEqual(failedWith(other), "gitlab.discussion.notHere")

        const drafted = yield* call(
          ctx,
          "draft_review",
          {
            comments: [
              { id: "a", body: "Later @bob." },
              { id: "b", body: "And this." },
            ],
          },
          MR_41,
        )
        assert.lengthOf(drafted.outputs?.drafted as ReadonlyArray<unknown>, 2)

        assert.deepStrictEqual(kindsOf(ctx.fake), [
          "merge_request.note",
          "merge_request.reply",
          "merge_request.discussion_resolved",
          "merge_request.discussion_resolved",
          "merge_request.draft_note",
          "merge_request.draft_note",
        ])
        assert.deepStrictEqual(
          ctx.fake.writes.map((one) => one.body),
          [
            { body: "Thanks \\@alice\n\\/approve" },
            { body: "Done." },
            { resolved: true },
            { resolved: false },
            { note: "Later \\@bob." },
            { note: "And this." },
          ],
        )
        // Drafts are never published: no discussion was added by them.
        const world = yield* SubscriptionRef.get(ctx.fake.world)
        const mr = world.mergeRequests.find((one) => one.id === 1041)
        assert.lengthOf(mr?.drafts ?? [], 2)
      }),
    ),
  )

  it.live("change the description over the one read, and refuse when it moved meanwhile", () =>
    withCaller(true, (ctx) =>
      Effect.gen(function* () {
        const read = yield* call(ctx, "get_merge_request")
        const description = String(read.outputs?.description)
        const same = yield* call(ctx, "update_description", { description })
        assert.deepStrictEqual(same.outputs, { changed: false, description })
        const wanted = `${description}\n\n/merge cc @bob`
        const changed = yield* call(ctx, "update_description", { description: wanted })
        assert.strictEqual(changed.outputs?.changed, true)
        assert.strictEqual(changed.outputs?.description, `${description}\n\n\\/merge cc \\@bob`)
        assert.deepStrictEqual(
          ctx.fake.writes.map((one) => one.body),
          [{ description: `${description}\n\n\\/merge cc \\@bob` }],
        )
        // Someone edits it on GitLab: Daive's row is the one it read, so nothing is sent.
        const before = ctx.fake.writes.length
        const stale = yield* call(ctx, "update_description", {
          description: `${description}\nMore.`,
        })
        assert.strictEqual(failedWith(stale), "gitlab.description.changed")
        assert.strictEqual(ctx.fake.writes.length, before)
      }),
    ),
  )

  it.live("start a manual job alone, and approve only the commit read", () =>
    withCaller(true, (ctx) =>
      Effect.gen(function* () {
        const played = yield* call(ctx, "play_job", { job: "deploy-review" }, MR_38)
        assert.deepInclude(played.outputs, { id: 6203, status: "pending" })
        const byId = yield* call(ctx, "play_job", { job: "6204" }, MR_38)
        assert.deepInclude(byId.outputs, { id: 6204, status: "pending" })
        for (const [job, key] of [
          ["smoke", "gitlab.job.several"],
          ["build", "gitlab.job.notManual"],
          ["release", "gitlab.job.unknown"],
        ] as const) {
          assert.strictEqual(failedWith(yield* call(ctx, "play_job", { job }, MR_38)), key, job)
        }
        yield* ctx.fake.change((world) => ({
          ...world,
          mergeRequests: world.mergeRequests.map((one) =>
            one.id === 1042 ? { ...one, pipeline: null, jobs: [] } : one,
          ),
        }))
        assert.strictEqual(
          failedWith(yield* call(ctx, "play_job", { job: "lint" }, MR_42)),
          "gitlab.job.noPipeline",
        )

        const read = yield* call(ctx, "get_merge_request", {}, MR_41)
        const sha = String(read.outputs?.sha)
        // Its start names it as well: the commit approved is the one read, in full.
        const approved = yield* call(ctx, "approve", { sha: sha.slice(0, 8) }, MR_41)
        assert.deepStrictEqual(approved.outputs, { sha })
        // A second approval: GitLab refuses, said in words.
        assert.strictEqual(
          failedWith(yield* call(ctx, "approve", {}, MR_41)),
          "gitlab.approve.notAllowed",
        )
        // A commit Daive did not read: refused before anything leaves.
        for (const other of ["0".repeat(40), "main"]) {
          assert.strictEqual(
            failedWith(yield* call(ctx, "approve", { sha: other }, MR_41)),
            "gitlab.approve.notRead",
            other,
          )
        }

        assert.deepStrictEqual(kindsOf(ctx.fake), ["job.play", "job.play", "merge_request.approve"])
        assert.deepStrictEqual(
          ctx.fake.writes.map((one) => one.body),
          [{}, {}, { sha }],
        )
      }),
    ),
  )

  it.live("start a trigger job, follow the pipeline it started, and run it again", () =>
    withCaller(true, (ctx) =>
      Effect.gen(function* () {
        const child = () => call(ctx, "get_child_pipeline", { job: "review-app" }, MR_38)
        assert.deepStrictEqual((yield* child()).outputs, {
          job_status: "manual",
          status: null,
          url: null,
          jobs: null,
        })
        assert.strictEqual(
          failedWith(yield* call(ctx, "get_child_pipeline", { job: "build" }, MR_38)),
          "gitlab.job.notTrigger",
        )
        // Not over yet: there is nothing to run again.
        assert.strictEqual(
          failedWith(yield* call(ctx, "retry_job", { job: "review-app" }, MR_38)),
          "gitlab.job.notOver",
        )
        const played = yield* call(ctx, "play_job", { job: "review-app" }, MR_38)
        assert.deepInclude(played.outputs, { id: 6205, status: "running" })
        const running = (yield* child()).outputs
        assert.deepInclude(running, { job_status: "running", status: "running" })
        assert.deepStrictEqual(
          ((running?.jobs ?? []) as ReadonlyArray<{ readonly name: string }>).map(
            (one) => one.name,
          ),
          ["deploy"],
        )

        // It ends: it can run again, as a new job with a new pipeline.
        yield* ctx.fake.change((world) => ({
          ...world,
          mergeRequests: world.mergeRequests.map((one) => ({
            ...one,
            jobs: one.jobs.map((job) =>
              job.child == null
                ? job
                : { ...job, status: "success", child: { ...job.child, status: "success" } },
            ),
          })),
        }))
        const over = (yield* child()).outputs
        assert.deepInclude(over, { job_status: "success", status: "success" })
        const again = yield* call(ctx, "retry_job", { job: "review-app" }, MR_38)
        assert.notStrictEqual(again.outputs?.id, 6205)
        assert.match(String(again.outputs?.url), new RegExp(`/-/jobs/${again.outputs?.id}$`))
        const next = (yield* child()).outputs
        assert.deepInclude(next, { job_status: "running", status: "running" })
        assert.notStrictEqual(next?.url, over?.url)
        assert.deepStrictEqual(kindsOf(ctx.fake), ["job.play", "job.retry"])
      }),
    ),
  )

  it.live("find the open merge request of a branch, as a target", () =>
    withCaller(false, (ctx) =>
      Effect.gen(function* () {
        const find = (inputs: Readonly<Record<string, unknown>>) =>
          call(ctx, "find_merge_request", { project: "team/api", ...inputs }, null)
        assert.deepStrictEqual((yield* find({ source_branch: "rate-limit" })).outputs, {
          merge_request: { ...MR_38, label: "team/api!38" },
        })
        assert.strictEqual(failedWith(yield* find({ source_branch: "nope" })), "gitlab.find.none")
        // A second one from the same branch: which one is said by where it goes.
        yield* ctx.fake.change((world) => ({
          ...world,
          mergeRequests: world.mergeRequests.map((one) =>
            one.id === 1041 ? { ...one, sourceBranch: "rate-limit", targetBranch: "next" } : one,
          ),
        }))
        assert.strictEqual(
          failedWith(yield* find({ source_branch: "rate-limit" })),
          "gitlab.find.several",
        )
        const into = yield* find({ source_branch: "rate-limit", target_branch: "next" })
        assert.deepInclude(into.outputs?.merge_request, MR_41)
      }),
    ),
  )

  it.live("start the job of the pipeline the card showed, and approve the commit it showed", () =>
    withCaller(true, (ctx) =>
      Effect.gen(function* () {
        // The card shows the job of the head pipeline Daive read; a push then starts another.
        const asked = yield* launch(ctx, "asked", "play_job", { job: "deploy-review" }, MR_38)
        const card = confirmOf(yield* cardOrEnd(ctx, asked))
        if (card === undefined) return yield* Effect.die("no card")
        assert.deepStrictEqual(
          card.preview.facts.map((one) => [textKeyOf(one.label), one.value]),
          [
            ["gitlab.job.fact.job", "deploy-review (#6203)"],
            ["gitlab.job.fact.stage", "deploy"],
            ["gitlab.job.fact.pipeline", "#5002"],
          ],
        )
        yield* ctx.fake.change((world) => ({
          ...world,
          mergeRequests: world.mergeRequests.map((one) =>
            one.id === 1038
              ? {
                  ...one,
                  pipeline: { id: 5099, status: "success", sha: "d00dfeed" },
                  jobs: one.jobs.map((job) => ({ ...job, id: job.id + 100 })),
                }
              : one,
          ),
        }))
        yield* ctx.core.AnswerWait({
          run: asked,
          wait: card.id,
          answer: { _tag: "Confirm", allow: true },
        })
        assert.strictEqual(failedWith(yield* resultOf(ctx, asked)), "gitlab.job.pipelineMoved")

        // The branch of a merge request moves after Daive read it: GitLab refuses its commit.
        yield* ctx.fake.change((world) => ({
          ...world,
          mergeRequests: world.mergeRequests.map((one) =>
            one.id === 1041
              ? {
                  ...one,
                  commits: (one.commits ?? []).map((commit, index) =>
                    index === 0 ? { ...commit, sha: "f".repeat(40) } : commit,
                  ),
                }
              : one,
          ),
        }))
        assert.strictEqual(
          failedWith(yield* call(ctx, "approve", {}, MR_41)),
          "gitlab.approve.moved",
        )
        // Nothing left but what GitLab refused.
        assert.deepStrictEqual(kindsOf(ctx.fake), [])
      }),
    ),
  )
})
