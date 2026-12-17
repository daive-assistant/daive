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

/** The instance of `synced`, as the core names it. */
const SYNCED = dataSourceId("gitlab", "synced", "all")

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
        // Every fixed view is a filter of the synced merge requests, none of whose queries was cut.
        const mine = readyOf(both)?.views.find((one) => one.view.id === "mine")
        assert.strictEqual(mine?.status?.id, SYNCED)
        assert.deepStrictEqual(readyOf(both)?.cut, [])
        assert.strictEqual(readyOf(both)?.synced.length, 9)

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
        yield* core.RefreshDataSource({ id: SYNCED })
        const failing = yield* until(
          core.WatchDataSources(),
          (all) => statusOf(all, SYNCED)?.state === "failing",
        )
        const status = statusOf(failing, SYNCED)
        assert.strictEqual(keyOf(status?.message), "core.connections.read.unreachable")
        assert.isNotNull(status?.failingSince)
        assert.isAbove(status?.rows ?? 0, 0)
        const kept = yield* until(gitlab.WatchMergeRequestViews(), () => true)
        assert.isAbove(itemsOf(kept, "mine").length, 0)

        // Back, then refused: not the same sentence.
        yield* fake.change(up)
        yield* core.RefreshDataSource({ id: SYNCED })
        yield* until(core.WatchDataSources(), (all) => statusOf(all, SYNCED)?.state === "ok")
        yield* fake.change((world) => ({ ...world, token: "another-made-up-token" }))
        yield* core.RefreshDataSource({ id: SYNCED })
        const refused = yield* until(
          core.WatchDataSources(),
          (all) => keyOf(statusOf(all, SYNCED)?.message) === "core.connections.read.refused",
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
    "makes a view as a filter of the synced merge requests, read from no GitLab call, and removes it",
    () =>
      Effect.gen(function* () {
        const fake = yield* fakeGitLab
        const core = yield* coreClient
        const gitlab = yield* pluginClient("gitlab", GitLabRpcs)
        yield* connect(fake.url)
        // Every read of the first sync ended: what is asked of GitLab from now on is counted.
        yield* until(core.WatchDataSources(), (all) => statusOf(all, SYNCED)?.state === "ok")

        // What is not a filter, or has no name, is refused with why.
        const badFilter = yield* Effect.flip(
          gitlab.SaveMergeRequestView({ id: null, name: "Backend", filter: "label:backend AND" }),
        )
        assert.strictEqual(keyOf(badFilter), "core.filters.error.end")
        const noName = yield* Effect.flip(
          gitlab.SaveMergeRequestView({ id: null, name: "  ", filter: "" }),
        )
        assert.strictEqual(keyOf(noName), "gitlab.views.refused.name")

        const asked = fake.requests.length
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

        // At once, from the synced rows alone: mine and those I review that pass, never bob's,
        // which no sync query brings.
        const made = yield* until(gitlab.WatchMergeRequestViews(), (state) =>
          itemsOf(state, "v1").some((item) => labelOf(item) === "team/api!41"),
        )
        const labels = itemsOf(made, "v1").map(labelOf)
        assert.includeMembers(labels, ["team/api!38", "team/api!41", "team/api!43"])
        assert.notInclude(labels, "team/api!50")
        assert.notInclude(labels, "team/web!9")
        const synced = readyOf(made)?.synced ?? []
        assert.deepStrictEqual(
          labels,
          synced
            .filter(
              (item) =>
                item.mergeRequest.project === "team/api" &&
                item.mergeRequest.labels.includes("backend") &&
                !item.mergeRequest.draft,
            )
            .map(labelOf),
        )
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
        assert.strictEqual(v1?.status?.id, SYNCED)
        // A view opens no data source of its own, and asked GitLab nothing.
        const sources = yield* until(core.WatchDataSources(), () => true)
        assert.deepStrictEqual(
          sources.filter((one) => one.owner === "gitlab").map((one) => one.id),
          [SYNCED],
        )
        assert.strictEqual(fake.requests.length, asked)

        // The sync widened to the project: bob's comes in, someone else's, with no block.
        yield* core.SetPluginSettings({
          plugin: "gitlab",
          values: {
            url: fake.url,
            syncQueries: ["author:@me", "reviewer:@me", "project:team/api"],
          },
        })
        const wider = yield* until(gitlab.WatchMergeRequestViews(), (state) =>
          itemsOf(state, "v1").some((item) => labelOf(item) === "team/api!50"),
        )
        const mr50 = itemsOf(wider, "v1").find((item) => labelOf(item) === "team/api!50")
        assert.deepStrictEqual(mr50?.blocks, [])
        assert.strictEqual(mr50?.mergeRequest.role, "other")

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
        // The synced rows stay: the view only filtered them.
        assert.include(readyOf(gone)?.synced.map(labelOf) ?? [], "team/api!51")
        const missing = yield* Effect.flip(gitlab.DeleteMergeRequestView({ id: "v1" }))
        assert.strictEqual(keyOf(missing), "gitlab.views.refused.missing")
      }).pipe(Effect.provide(TestApp({ plugins: [PLUGIN] })), Effect.scoped),
    60_000,
  )

  it.live(
    "syncs what the sync queries keep, narrowed or widened, and refuses one that is not a filter",
    () =>
      Effect.gen(function* () {
        const fake = yield* fakeGitLab
        const core = yield* coreClient
        const gitlab = yield* pluginClient("gitlab", GitLabRpcs)
        const first = yield* connect(fake.url)
        const tab = (yield* until(core.WatchPluginSettings(), (all) =>
          all.some((one) => one.plugin === "gitlab"),
        )).find((one) => one.plugin === "gitlab")
        assert.deepStrictEqual(tab?.values.syncQueries, [
          "author:@me",
          "assignee:@me",
          "reviewer:@me",
        ])
        const projectsOf = (state: GitLabState) =>
          [
            ...new Set((readyOf(state)?.synced ?? []).map((item) => item.mergeRequest.project)),
          ].sort()
        assert.deepStrictEqual(projectsOf(first), ["team/api", "team/web"])

        // A query that is not a filter is refused, with why, and nothing changes.
        const refused = yield* Effect.flip(
          core.SetPluginSettings({
            plugin: "gitlab",
            values: { syncQueries: ["author:@me", "label:backend AND"] },
          }),
        )
        assert.deepStrictEqual(
          refused._tag === "Refused" ? refused.issues?.map((one) => [one.at, one.code]) : null,
          [["syncQueries", "core.filters.error.end"]],
        )

        // Narrowed to one project: only what it keeps is synced, the rest leaves.
        yield* core.SetPluginSettings({
          plugin: "gitlab",
          values: { syncQueries: ["project:team/web"] },
        })
        const narrow = yield* until(
          gitlab.WatchMergeRequestViews(),
          (state) => projectsOf(state).join() === "team/web",
        )
        assert.isTrue(
          (readyOf(narrow)?.synced ?? []).every((item) => item.mergeRequest.project === "team/web"),
        )
        // Each query was one GitLab list, from the project it names.
        assert.isTrue(
          fake.requests.some((request) =>
            request.url.includes("/projects/team%2Fweb/merge_requests"),
          ),
        )

        // Widened, with a condition GitLab cannot narrow: Daive keeps what it passes once read.
        yield* core.SetPluginSettings({
          plugin: "gitlab",
          values: { syncQueries: ["project:team/api AND stage:inProgress"] },
        })
        const staged = yield* until(gitlab.WatchMergeRequestViews(), (state) => {
          const synced = readyOf(state)?.synced ?? []
          return (
            synced.length > 0 && synced.every((item) => item.mergeRequest.project === "team/api")
          )
        })
        assert.isTrue((readyOf(staged)?.synced ?? []).every((item) => item.stage === "inProgress"))

        // A new list of queries is a first read: it tells nobody.
        const notices = yield* until(core.WatchNotifications(), () => true)
        assert.deepStrictEqual(
          notices.filter((one) => one.source === "gitlab"),
          [],
        )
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
