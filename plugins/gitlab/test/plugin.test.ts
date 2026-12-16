import { fileURLToPath } from "node:url"
import { coreClient, pluginClient, TestApp } from "@daive/sandbox/testing"
import { type DataSourceStatus, dataSourceId, isTextKey, type Text } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import { Effect, Option, Redacted, Stream } from "effect"
import { down, up } from "../src/sandbox/cues.ts"
import { FAKE_TOKEN } from "../src/sandbox/world.ts"
import {
  GitLabRpcs,
  type GitLabState,
  type MergeRequestItem,
  referenceOf,
} from "../src/shared/index.ts"
import { fakeGitLab } from "./fakeGitLab.ts"

/** The plugin's folder, as a project lists it. */
const PLUGIN = fileURLToPath(new URL("..", import.meta.url))

/** The instance of `mine`, as the core names it. */
const MINE = dataSourceId("gitlab", "mine", "me")

/** The key of a `Text`, or of a refusal's message; `null` otherwise: tests never read a sentence. */
const keyOf = (given: Text | { readonly _tag: string } | null | undefined): string | null => {
  if (given === null || given === undefined) return null
  if ("_tag" in given) {
    return given._tag === "Refused" && "message" in given ? keyOf(given.message as Text) : null
  }
  return isTextKey(given) ? given.key : null
}

/** The first element of `stream` that `test` accepts, within 10 s. */
const until = <A, E, R>(stream: Stream.Stream<A, E, R>, test: (a: A) => boolean) =>
  stream.pipe(
    Stream.filter(test),
    Stream.runHead,
    Effect.map(Option.getOrThrow),
    Effect.timeout("10 seconds"),
  )

type Ready = Extract<GitLabState, { readonly _tag: "Ready" }>

const readyOf = (state: GitLabState): Ready | null => (state._tag === "Ready" ? state : null)

/** The merge requests of the view `id`. */
const itemsOf = (state: GitLabState, id: string): ReadonlyArray<MergeRequestItem> =>
  readyOf(state)?.views.find((one) => one.view.id === id)?.items ?? []

const labelOf = (item: MergeRequestItem) => referenceOf(item.mergeRequest)

/** Its stage and what blocks it. */
const stagesOf = (item: MergeRequestItem) => [item.stage, ...item.blocks]

/** Connects the plugin to the fake, and waits for its first read. */
const connect = (url: string) =>
  Effect.gen(function* () {
    const core = yield* coreClient
    yield* core.SetPluginSettings({ plugin: "gitlab", values: { url } })
    yield* core.SetPluginSecret({
      plugin: "gitlab",
      name: "token",
      value: Redacted.make(FAKE_TOKEN),
    })
    const gitlab = yield* pluginClient("gitlab", GitLabRpcs)
    return yield* until(
      gitlab.WatchMergeRequestViews(),
      (state) => itemsOf(state, "mine").length > 0,
    )
  })

const statusOf = (all: ReadonlyArray<DataSourceStatus>, id: string) =>
  all.find((one) => one.id === id)

describe("the GitLab plugin, against the fake GitLab", () => {
  it.live(
    "connects, lists my merge requests by stage, reads one, and says unreachable apart from refused",
    () =>
      Effect.gen(function* () {
        const fake = yield* fakeGitLab
        const core = yield* coreClient
        const gitlab = yield* pluginClient("gitlab", GitLabRpcs)

        // No address and no token: not configured, and no source is read.
        yield* until(gitlab.WatchMergeRequestViews(), (state) => state._tag === "NotConfigured")

        const ready = yield* connect(fake.url)
        const check = yield* core.CheckPluginSettings({ plugin: "gitlab" })
        assert.isTrue(check.ok)
        assert.strictEqual(keyOf(check.summary), "core.connections.check.ok")
        assert.include(
          check.facts.map((fact) => fact.value),
          "@camille",
        )
        assert.notInclude(JSON.stringify(check), FAKE_TOKEN)

        // Both views, one merge request per stage.
        const stagesIn = (state: GitLabState, view: string) =>
          [...new Set(itemsOf(state, view).flatMap(stagesOf))].sort()
        assert.deepStrictEqual(stagesIn(ready, "mine"), [
          "awaitingReview",
          "conflicts",
          "inProgress",
          "inReview",
          "pipelineFailed",
          "ready",
          "threads",
        ])
        const both = yield* until(
          gitlab.WatchMergeRequestViews(),
          (state) => itemsOf(state, "toReview").length === 3,
        )
        assert.deepStrictEqual(stagesIn(both, "toReview"), ["approved", "reviewing", "toReview"])
        assert.strictEqual(readyOf(both)?.me, "camille")
        assert.strictEqual(readyOf(both)?.origin, fake.url)
        const mr42 = itemsOf(both, "mine").find((item) => labelOf(item) === "team/api!42")
        assert.strictEqual(mr42?.mergeRequest.sourceBranch, "fix-login-redirect")
        assert.isTrue(mr42?.mergeRequest.url.startsWith(fake.url))
        // Someone else's merge request is in no fixed view.
        assert.isFalse(
          readyOf(both)?.views.some((one) =>
            one.items.some((item) => labelOf(item) === "team/api!50"),
          ) ?? true,
        )
        const mine = readyOf(both)?.views.find((one) => one.view.id === "mine")
        assert.isNull(mine?.total)
        assert.strictEqual(mine?.status?.id, MINE)

        // A new review label applies at once: no merge request of mine wears it, all in progress.
        yield* core.SetPluginSettings({
          plugin: "gitlab",
          values: { url: fake.url, readyLabel: "made-up-label" },
        })
        const relabelled = yield* until(
          gitlab.WatchMergeRequestViews(),
          (state) => readyOf(state)?.readyLabel === "made-up-label",
        )
        assert.isTrue(itemsOf(relabelled, "mine").every((item) => item.stage === "inProgress"))
        yield* core.SetPluginSettings({
          plugin: "gitlab",
          values: { url: fake.url, readyLabel: "RFR" },
        })
        yield* until(gitlab.WatchMergeRequestViews(), (state) =>
          itemsOf(state, "mine").some((item) => item.stage === "ready"),
        )

        // The page reads one merge request: from the store, its threads and people with it.
        const detail = yield* gitlab.ListMergeRequest({ project: "team/api", iid: 41 })
        assert.strictEqual(detail.mergeRequest.unresolvedThreads, 2)
        assert.strictEqual(
          detail.discussions.filter((one) => one.kind === "thread" && !one.resolved).length,
          2,
        )
        assert.strictEqual(detail.mergeRequest.extras.author.name, "Camille Martin")
        assert.deepStrictEqual(
          detail.mergeRequest.extras.reviewers.map((one) => [one.username, one.state]),
          [
            ["bob", "requested_changes"],
            ["alice", "approved"],
          ],
        )
        assert.deepStrictEqual(
          detail.facts.approvalRules.map((rule) => [rule.name, rule.approved]),
          [
            ["Backend", true],
            ["Orders", false],
          ],
        )
        const fresh = yield* gitlab.ListMergeRequest({ project: "team/api", iid: 41, fresh: true })
        assert.strictEqual(fresh.mergeRequest.id, detail.mergeRequest.id)

        // Its pipeline with its jobs, and its commits.
        const pipeline = yield* gitlab.ListMergeRequestPipeline({ project: "team/api", iid: 42 })
        assert.strictEqual(pipeline.pipeline?.status, "running")
        assert.deepStrictEqual(
          pipeline.jobs.map((job) => [job.name, job.stage, job.status]),
          [
            ["lint", "test", "success"],
            ["unit", "test", "running"],
          ],
        )
        assert.isTrue(pipeline.readable)
        const passed = yield* gitlab.ListMergeRequestPipeline({ project: "team/api", iid: 41 })
        assert.deepStrictEqual(
          passed.jobs.map((job) => job.name),
          ["build", "lint", "unit"],
        )
        const commits = yield* gitlab.ListMergeRequestCommits({ project: "team/api", iid: 42 })
        assert.strictEqual(commits.commits.length, 3)
        assert.strictEqual(commits.more, 0)
        const missing = yield* Effect.flip(
          gitlab.ListMergeRequest({ project: "team/api", iid: 999 }),
        )
        assert.strictEqual(missing._tag === "RemoteFailed" ? missing.reason : null, "missing")

        // The palette finds an open merge request Daive holds, by its title or its reference:
        // someone else's that no view lists is not held.
        const matches = yield* gitlab.ListMergeRequestMatches({ query: "orders" })
        assert.deepStrictEqual(matches.map(labelOf), ["team/api!41"])
        const byReference = yield* gitlab.ListMergeRequestMatches({ query: "team/web!" })
        assert.deepStrictEqual(byReference.map(labelOf).sort(), ["team/web!12", "team/web!9"])

        // Unreachable: the source says since when, and the list is kept.
        yield* fake.change(down)
        yield* core.RefreshDataSource({ id: MINE })
        const failing = yield* until(
          core.WatchDataSources(),
          (all) => statusOf(all, MINE)?.state === "failing",
        )
        const status = statusOf(failing, MINE)
        assert.strictEqual(keyOf(status?.message), "core.connections.read.unreachable")
        assert.isNotNull(status?.failingSince)
        assert.isAbove(status?.rows ?? 0, 0)
        const kept = yield* until(gitlab.WatchMergeRequestViews(), () => true)
        assert.isAbove(itemsOf(kept, "mine").length, 0)

        // Back, then refused: not the same sentence.
        yield* fake.change(up)
        yield* core.RefreshDataSource({ id: MINE })
        yield* until(core.WatchDataSources(), (all) => statusOf(all, MINE)?.state === "ok")
        yield* fake.change((world) => ({ ...world, token: "another-made-up-token" }))
        yield* core.RefreshDataSource({ id: MINE })
        const refused = yield* until(
          core.WatchDataSources(),
          (all) => keyOf(statusOf(all, MINE)?.message) === "core.connections.read.refused",
        )
        assert.notInclude(JSON.stringify(refused), FAKE_TOKEN)
        const refusedCheck = yield* core.CheckPluginSettings({ plugin: "gitlab" })
        assert.isFalse(refusedCheck.ok)
        assert.strictEqual(keyOf(refusedCheck.summary), "core.connections.check.refused")

        // The token went in a header, and in nothing GitLab could log as a URL; only reads went.
        assert.isTrue(fake.requests.every((request) => !request.url.includes(FAKE_TOKEN)))
        assert.isTrue(fake.requests.some((request) => request.authorized))
        assert.isTrue(fake.requests.every((request) => request.method === "GET"))
      }).pipe(Effect.provide(TestApp({ plugins: [PLUGIN] })), Effect.scoped),
    60_000,
  )

  it.live(
    "makes a view of others' merge requests from a filter, lists what it keeps, and removes it",
    () =>
      Effect.gen(function* () {
        const fake = yield* fakeGitLab
        const gitlab = yield* pluginClient("gitlab", GitLabRpcs)
        yield* connect(fake.url)

        // What is not a filter, or has no name, is refused with why.
        const badFilter = yield* Effect.flip(
          gitlab.SaveMergeRequestView({ id: null, name: "Backend", filter: "label:backend AND" }),
        )
        assert.strictEqual(keyOf(badFilter), "core.filters.error.end")
        const noName = yield* Effect.flip(
          gitlab.SaveMergeRequestView({ id: null, name: "  ", filter: "" }),
        )
        assert.strictEqual(keyOf(noName), "gitlab.views.refused.name")

        const view = yield* gitlab.SaveMergeRequestView({
          id: null,
          name: "Backend",
          filter: "project:team/api and label:backend and not draft",
        })
        assert.deepStrictEqual(view, {
          id: "v1",
          name: "Backend",
          filter: "project:team/api AND label:backend AND NOT draft",
        })

        // Read at once: bob's merge request comes in, alice's draft does not; mine and those I
        // review that pass are there too.
        const made = yield* until(gitlab.WatchMergeRequestViews(), (state) =>
          itemsOf(state, "v1").some((item) => labelOf(item) === "team/api!50"),
        )
        const labels = itemsOf(made, "v1").map(labelOf)
        assert.includeMembers(labels, ["team/api!38", "team/api!41", "team/api!43", "team/api!50"])
        assert.notInclude(labels, "team/api!51")
        assert.notInclude(labels, "team/web!9")
        assert.deepStrictEqual(readyOf(made)?.customViews, [view])
        assert.deepStrictEqual(
          readyOf(made)?.views.map((one) => [one.view.id, one.view.custom]),
          [
            ["mine", false],
            ["toReview", false],
            ["v1", true],
          ],
        )
        const v1 = readyOf(made)?.views.find((one) => one.view.id === "v1")
        assert.strictEqual(v1?.status?.id, dataSourceId("gitlab", "view", "v1"))
        // Someone else's carries no block: it waits for nobody.
        const mr50 = itemsOf(made, "v1").find((item) => labelOf(item) === "team/api!50")
        assert.deepStrictEqual(mr50?.blocks, [])
        assert.strictEqual(mr50?.mergeRequest.role, "other")
        // GitLab narrowed the list by what every merge request of the view must meet.
        assert.isTrue(
          fake.requests.some(
            (request) =>
              request.url.includes("/projects/team%2Fapi/merge_requests") &&
              request.url.includes("labels=backend") &&
              request.url.includes("wip=no"),
          ),
        )

        // Changed, then removed: its list follows, then goes.
        yield* gitlab.SaveMergeRequestView({ id: "v1", name: "Backend", filter: "label:backend" })
        yield* until(gitlab.WatchMergeRequestViews(), (state) =>
          itemsOf(state, "v1").some((item) => labelOf(item) === "team/api!51"),
        )
        yield* gitlab.DeleteMergeRequestView({ id: "v1" })
        const gone = yield* until(
          gitlab.WatchMergeRequestViews(),
          (state) => readyOf(state)?.customViews.length === 0,
        )
        assert.isFalse(readyOf(gone)?.views.some((one) => one.view.id === "v1") ?? true)
        const missing = yield* Effect.flip(gitlab.DeleteMergeRequestView({ id: "v1" }))
        assert.strictEqual(keyOf(missing), "gitlab.views.refused.missing")
      }).pipe(Effect.provide(TestApp({ plugins: [PLUGIN] })), Effect.scoped),
    60_000,
  )

  it.live(
    "makes a filter, tells each merge request the filters it passes, and removes it",
    () =>
      Effect.gen(function* () {
        const fake = yield* fakeGitLab
        const gitlab = yield* pluginClient("gitlab", GitLabRpcs)
        yield* connect(fake.url)

        const noName = yield* Effect.flip(
          gitlab.SaveMergeRequestFilter({ id: null, name: " ", filter: "label:backend" }),
        )
        assert.strictEqual(keyOf(noName), "gitlab.filters.refused.name")
        const badFilter = yield* Effect.flip(
          gitlab.SaveMergeRequestFilter({ id: null, name: "Backend", filter: "(label:backend" }),
        )
        assert.strictEqual(keyOf(badFilter), "core.filters.error.unclosed")

        const filter = yield* gitlab.SaveMergeRequestFilter({
          id: null,
          name: "Backend",
          filter: "label:backend",
        })
        assert.deepStrictEqual(filter, { id: "f1", name: "Backend", filter: "label:backend" })

        // Every row says whether it passes; a filter is no view: no list of its own.
        const made = yield* until(gitlab.WatchMergeRequestViews(), (state) =>
          (readyOf(state)?.views ?? []).some((one) =>
            one.items.some((item) => item.filters.includes("f1")),
          ),
        )
        const ready = readyOf(made)
        assert.deepStrictEqual(ready?.filters, [filter])
        assert.isFalse(ready?.views.some((one) => one.view.id === "f1") ?? true)
        const rows = ready?.views.flatMap((one) => one.items) ?? []
        const backend = (item: MergeRequestItem) => item.mergeRequest.labels.includes("backend")
        assert.isTrue(rows.some((item) => !backend(item)))
        for (const item of rows) {
          assert.deepStrictEqual(item.filters, backend(item) ? ["f1"] : [], labelOf(item))
        }

        // Changed: the rows follow; removed: none passes any more, and its id is not given again.
        yield* gitlab.SaveMergeRequestFilter({ id: "f1", name: "Nothing", filter: "label:none" })
        yield* until(gitlab.WatchMergeRequestViews(), (state) =>
          (readyOf(state)?.views ?? []).every((one) =>
            one.items.every((item) => item.filters.length === 0),
          ),
        )
        yield* gitlab.DeleteMergeRequestFilter({ id: "f1" })
        const gone = yield* until(
          gitlab.WatchMergeRequestViews(),
          (state) => readyOf(state)?.filters.length === 0,
        )
        assert.deepStrictEqual(readyOf(gone)?.customViews, [])
        const missing = yield* Effect.flip(gitlab.DeleteMergeRequestFilter({ id: "f1" }))
        assert.strictEqual(keyOf(missing), "gitlab.filters.refused.missing")
        const again = yield* gitlab.SaveMergeRequestFilter({
          id: null,
          name: "Again",
          filter: "draft",
        })
        assert.strictEqual(again.id, "f2")
      }).pipe(Effect.provide(TestApp({ plugins: [PLUGIN] })), Effect.scoped),
    60_000,
  )
})
