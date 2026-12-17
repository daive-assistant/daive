import { existsSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { coreClient, pluginClient, SandboxTestApp, sandboxClient } from "@daive/sandbox/testing"
import {
  type DataSourceStatus,
  dataSourceId,
  isTextKey,
  type Notification,
  type Text,
} from "@daive/sdk/contracts"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import { Effect, Option, Stream } from "effect"
import { GitLabRpcs, type GitLabState, referenceOf } from "../src/shared/index.ts"

/** The project of the example, whose sandbox these tests run (on a home of their own). */
const PROJECT = fileURLToPath(new URL("../../../examples/gitlab", import.meta.url))

const SYNCED = dataSourceId("gitlab", "synced", "all")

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

const itemsOf = (state: GitLabState, view: string) =>
  state._tag === "Ready" ? (state.views.find((one) => one.view.id === view)?.items ?? []) : []

const referencesOf = (state: GitLabState, view: string) =>
  itemsOf(state, view).map((item) => referenceOf(item.mergeRequest))

/** The item of `reference` in the view `view`. */
const itemOf = (state: GitLabState, view: string, reference: string) =>
  itemsOf(state, view).find((item) => referenceOf(item.mergeRequest) === reference)

/** The plugin's notices of `kind` about `reference`, once there is one. */
const noticeOf = (kind: string, reference: string) =>
  Effect.gen(function* () {
    const core = yield* coreClient
    const all = yield* until(core.WatchNotifications(), (all) =>
      all.some((one) => isAbout(one, kind, reference)),
    )
    return all.filter((one) => isAbout(one, kind, reference))
  })

const isAbout = (notice: Notification, kind: string, reference: string) =>
  notice.source === "gitlab" &&
  notice.kind === kind &&
  isTextKey(notice.title) &&
  notice.title.params?.reference === reference

describe("the sandbox of the GitLab plugin", () => {
  it.live(
    "connects `ready` to its fake GitLab, and each cue moves the fake's world, which the store follows",
    () =>
      Effect.gen(function* () {
        yield* Effect.gen(function* () {
          const sandbox = yield* sandboxClient
          const core = yield* coreClient
          const gitlab = yield* pluginClient("gitlab", GitLabRpcs)

          // The seed points the plugin at the fake, on the loopback, its token in the vault.
          const info = yield* sandbox.ListSandboxInfo()
          const remote = info.remotes.gitlab
          assert.match(remote ?? "", /^http:\/\/127\.0\.0\.1:\d+$/)
          const tabs = yield* until(core.WatchPluginSettings(), (all) =>
            all.some((one) => one.plugin === "gitlab"),
          )
          const tab = tabs.find((one) => one.plugin === "gitlab")
          assert.strictEqual(tab?.values.url, remote)
          assert.deepStrictEqual(tab?.values.syncQueries, [
            "author:@me",
            "assignee:@me",
            "reviewer:@me",
          ])
          assert.notProperty(tab?.values ?? {}, "token")
          const check = yield* core.CheckPluginSettings({ plugin: "gitlab" })
          assert.isTrue(check.ok)
          assert.include(
            check.facts.map((fact) => fact.value),
            "@camille",
          )
          // Its world is kept in the sandbox's home, across its restarts.
          assert.isTrue(existsSync(join(info.home, "fakes", "gitlab", "world.json")))

          assert.deepStrictEqual(
            (yield* sandbox.ListCues())
              .filter((cue) => cue.plugin === "gitlab")
              .map((cue) => cue.name)
              .sort(),
            [
              "approved",
              "commits-pushed",
              "gitlab-down",
              "gitlab-up",
              "merged",
              "pipeline-fails",
              "pipeline-passes",
              "pipeline-runs",
              "review-requested",
              "thread-replied",
              "threads-added",
            ],
          )

          const first = yield* until(
            gitlab.WatchMergeRequestViews(),
            (state) => itemOf(state, "mine", "team/api!42") !== undefined,
          )
          assert.strictEqual(itemsOf(first, "mine").length, 6)
          assert.strictEqual(itemsOf(first, "toReview").length, 3)
          const view = (test: (state: GitLabState) => boolean) =>
            until(gitlab.WatchMergeRequestViews(), test)

          // A failed pipeline: the list shows it at once, and I am told.
          yield* sandbox.Happen({ cue: "pipeline-fails" })
          yield* view(
            (state) =>
              itemOf(state, "mine", "team/api!42")?.blocks.includes("pipelineFailed") === true,
          )
          const [failed] = yield* noticeOf("pipelineFailed", "team/api!42")
          assert.strictEqual(failed?.href, "/p/gitlab/mr/team/api!42")

          // Green again.
          yield* sandbox.Happen({ cue: "pipeline-passes" })
          yield* noticeOf("pipelinePassed", "team/api!42")

          // A new pipeline that runs: shown, not told.
          yield* sandbox.Happen({ cue: "pipeline-runs", args: { reference: "team/api!42" } })
          yield* view(
            (state) => itemOf(state, "mine", "team/api!42")?.mergeRequest.pipeline === "running",
          )
          const pipeline = yield* gitlab.ListMergeRequestPipeline({ project: "team/api", iid: 42 })
          assert.strictEqual(pipeline.pipeline?.status, "running")

          // A colleague opens threads on it.
          yield* sandbox.Happen({ cue: "threads-added" })
          const [threads] = yield* noticeOf("newThreads", "team/api!42")
          const title = threads?.title
          assert.deepStrictEqual(title !== undefined && isTextKey(title) ? title.params : null, {
            reference: "team/api!42",
            count: 2,
          })

          // A colleague replies in a thread of one of mine (Bob's open thread on !41).
          yield* sandbox.Happen({ cue: "thread-replied" })
          yield* noticeOf("threadReplied", "team/api!41")

          // Bob pushes to the one of his I review: I may look again.
          yield* sandbox.Happen({ cue: "commits-pushed", args: { reference: "team/api!35" } })
          yield* noticeOf("commitsPushed", "team/api!35")

          // Someone approves one of mine that waited for it: approved, then ready.
          yield* sandbox.Happen({ cue: "approved", args: { reference: "team/api!40", by: "bob" } })
          yield* noticeOf("approved", "team/api!40")
          yield* view((state) => itemOf(state, "mine", "team/api!40")?.stage === "ready")

          // A review asked of me: in the list to review, and told.
          yield* sandbox.Happen({ cue: "review-requested" })
          yield* noticeOf("toReview", "team/api!57")
          yield* view((state) => itemOf(state, "toReview", "team/api!57")?.stage === "toReview")

          // Merged: it leaves my list, and I am told.
          yield* sandbox.Happen({ cue: "merged" })
          yield* noticeOf("merged", "team/api!42")
          yield* view((state) => !referencesOf(state, "mine").includes("team/api!42"))

          // GitLab down: the source fails, what it read stays; back up, it reads again.
          yield* sandbox.Happen({ cue: "gitlab-down" })
          const statuses = (test: (status: DataSourceStatus) => boolean) =>
            until(core.WatchDataSources(), (all) =>
              all.some((one) => one.id === SYNCED && test(one)),
            ).pipe(Effect.map((all) => all.find((one) => one.id === SYNCED)))
          const failing = yield* statuses((one) => one.state === "failing")
          assert.strictEqual(keyOf(failing?.message), "core.connections.read.unreachable")
          assert.isAbove(failing?.rows ?? 0, 0)
          assert.isAbove(itemsOf(yield* view(() => true), "mine").length, 0)
          yield* sandbox.Happen({ cue: "gitlab-up" })
          yield* statuses((one) => one.state === "ok")

          // Every notice says a reference, never a title a colleague wrote.
          const all = yield* until(core.WatchNotifications(), () => true)
          assert.notInclude(JSON.stringify(all), "Fix login redirect")
          assert.notInclude(JSON.stringify(all), "Export the audit log")
        }).pipe(Effect.provide(SandboxTestApp({ project: PROJECT, seed: "ready" })), Effect.scoped)
      }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
    60_000,
  )

  it.live("leaves `empty` to be connected, its fake served all the same", () =>
    Effect.gen(function* () {
      yield* Effect.gen(function* () {
        const info = yield* (yield* sandboxClient).ListSandboxInfo()
        assert.strictEqual(info.profile, "empty")
        assert.isDefined(info.remotes.gitlab)
        const gitlab = yield* pluginClient("gitlab", GitLabRpcs)
        const state = yield* until(gitlab.WatchMergeRequestViews(), () => true)
        assert.strictEqual(state._tag, "NotConfigured")
        const core = yield* coreClient
        assert.deepStrictEqual(
          (yield* core
            .WatchDataSources()
            .pipe(Stream.runHead, Effect.map(Option.getOrThrow))).filter(
            (one) => one.owner === "gitlab",
          ),
          [],
        )
      }).pipe(Effect.provide(SandboxTestApp({ project: PROJECT, seed: "empty" })), Effect.scoped)
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )
})
