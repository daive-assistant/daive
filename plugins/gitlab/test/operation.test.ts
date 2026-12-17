import { fileURLToPath } from "node:url"
import { coreClient, pluginClient, TestApp } from "@daive/sandbox/testing"
import {
  Allow,
  type CatalogSnapshot,
  Deny,
  dataSourceId,
  isTextKey,
  type Session,
  type SessionEntry,
  type TargetLookup,
  type Text,
} from "@daive/sdk/contracts"
import { Sessions } from "@daive/sdk/server"
import { assert, describe, it } from "@effect/vitest"
import { Effect, Option, Redacted, Stream } from "effect"
import { pipelineFails, pipelinePasses } from "../src/sandbox/cues.ts"
import { FAKE_TOKEN } from "../src/sandbox/world.ts"
import { GitLabRpcs, type GitLabState } from "../src/shared/index.ts"
import { fakeGitLab } from "./fakeGitLab.ts"

/**
 * The merge request kind and its two operations, through the real app and a scripted Claude Code
 * that calls their session tools, against the fake GitLab. Never a real instance.
 */

/** The plugin's folder, as a project lists it; also where the scripted sessions run. */
const PLUGIN = fileURLToPath(new URL("..", import.meta.url))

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

const keyOf = (text: Text | null | undefined) =>
  text !== null && text !== undefined && isTextKey(text) ? text.key : null

/** The first element of `stream` that `test` accepts, within 10 s. */
const until = <A, E, R>(stream: Stream.Stream<A, E, R>, test: (a: A) => boolean) =>
  stream.pipe(
    Stream.filter(test),
    Stream.runHead,
    Effect.map(Option.getOrThrow),
    Effect.timeout("10 seconds"),
  )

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
    const gitlab = yield* pluginClient("gitlab", GitLabRpcs)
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
  const { id } = yield* (yield* Sessions).create({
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
      assert.strictEqual(gone?._tag === "Gone" && keyOf(gone.reason), "gitlab.kind.missing")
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
          request.preview?.facts.map((fact) => [keyOf(fact.label), fact.value]),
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
          fake.writes.map((one) => [one.kind, one.mr]),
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
      assert.strictEqual(keyOf(can.summary), "gitlab.check.canWrite")
      // The token may read only: GitLab answers 403 to a post.
      yield* fake.change((world) => ({ ...world, scopes: ["read_api"] }))
      const cannot = yield* core.CheckPluginSettings({ plugin: "gitlab" })
      assert.strictEqual(keyOf(cannot.summary), "gitlab.check.readOnlyWrites")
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
