import { fileURLToPath } from "node:url"
import { coreClient, pluginClient, TestApp } from "@daive/sandbox/testing"
import {
  type DaiveEvent,
  type DataSourceStatus,
  dataSourceId,
  isTextKey,
  type Notification,
  type Text,
} from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import { Effect, Layer, Logger, Option, Redacted, Stream } from "effect"
import { commitsPushed, down, merged, pipelineFails, threadReplied } from "../src/sandbox/cues.ts"
import type { FakeMergeRequest, FakeWorld } from "../src/sandbox/state.ts"
import { FAKE_TOKEN } from "../src/sandbox/world.ts"
import { OPENED_MAX } from "../src/server/application/sources.ts"
import { GitLabRpcs, type GitLabState, referenceOf } from "../src/shared/index.ts"
import { fakeGitLab } from "./fakeGitLab.ts"

/** The plugin's folder, as a project lists it. */
const PLUGIN = fileURLToPath(new URL("..", import.meta.url))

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

/** Every line the app logs, as it would be written. */
const logged: Array<string> = []
const Collected = Logger.layer([
  Logger.make(({ message }) => {
    logged.push(JSON.stringify(message))
  }),
])

/** The app with the plugin alone, every line it logs collected. */
const app = TestApp({ plugins: [PLUGIN] }).pipe(Layer.provide(Collected))

const itemsOf = (state: GitLabState, view: string) =>
  state._tag === "Ready" ? (state.views.find((one) => one.view.id === view)?.items ?? []) : []

/** What the plugin told the person, and what it recorded, now. */
const told = Effect.gen(function* () {
  const core = yield* coreClient
  const notices = yield* until(core.WatchNotifications(), () => true)
  const events = yield* until(core.WatchEvents({ filter: { owner: "gitlab" } }), () => true)
  return {
    notices: notices.filter((one) => one.source === "gitlab"),
    events: events.events,
  }
})

const noticeKinds = (notices: ReadonlyArray<Notification>) => notices.map((one) => one.kind)
const eventNames = (events: ReadonlyArray<DaiveEvent>) => events.map((one) => one.name)

/** The status of `id` once `when` accepts it. */
const statusWhen = (id: string, when: (status: DataSourceStatus) => boolean) =>
  Effect.gen(function* () {
    const core = yield* coreClient
    const all = yield* until(core.WatchDataSources(), (all) =>
      all.some((one) => one.id === id && when(one)),
    )
    return all.find((one) => one.id === id) as DataSourceStatus
  })

/** Connects the plugin to the fake, and waits until `synced` was read. */
const connect = (url: string) =>
  Effect.gen(function* () {
    const core = yield* coreClient
    yield* core.SetPluginSettings({ plugin: "gitlab", values: { url } })
    yield* core.SetPluginSecret({
      plugin: "gitlab",
      name: "token",
      value: Redacted.make(FAKE_TOKEN),
    })
    // The settings and the token each had it read again: once they all ended, it settled.
    yield* statusWhen(SYNCED, (one) => one.state === "ok" && one.rows > 0)
    yield* core.RefreshDataSource({ id: SYNCED })
  })

/** The merge request `team/api!<iid>` of `world` changed by `change`, stamped `at`. */
const moved =
  (iid: number, at: number, change: (mr: FakeMergeRequest, world: FakeWorld) => FakeMergeRequest) =>
  (world: FakeWorld): FakeWorld => ({
    ...world,
    mergeRequests: world.mergeRequests.map((mr) =>
      mr.projectId === 1 && mr.iid === iid
        ? { ...change(mr, world), updatedAt: new Date(at).toISOString() }
        : mr,
    ),
  })

/** I am asked to review `team/api!<iid>`. */
const reviewerAdded = (iid: number, at: number) =>
  moved(iid, at, (mr, world) => ({ ...mr, reviewers: [...mr.reviewers, world.me] }))

/** `team/api!<iid>` closed, or opened again. */
const stateSet = (iid: number, at: number, state: "opened" | "closed") =>
  moved(iid, at, (mr) => ({ ...mr, state }))

/** The ids of the open instances of the source `opened`. */
const openedIds = Effect.gen(function* () {
  const core = yield* coreClient
  const all = yield* until(core.WatchDataSources(), () => true)
  return all.filter((one) => one.source === "opened").map((one) => one.id)
})

describe("the GitLab plugin's data sources, on the store", () => {
  it.live(
    "tell nobody of a first read, then tell a failed pipeline once, by reference only",
    () =>
      Effect.gen(function* () {
        const fake = yield* fakeGitLab
        const core = yield* coreClient
        yield* connect(fake.url)

        // Where things stand is no news.
        const first = yield* told
        assert.deepStrictEqual(first.notices, [])
        assert.deepStrictEqual(first.events, [])

        // A pipeline fails at GitLab: one notice, about that merge request, and two events: it
        // failed, and it finished (recorded only, with no notice of its own).
        yield* fake.change(pipelineFails)
        yield* core.RefreshDataSource({ id: SYNCED })
        const after = yield* told
        assert.deepStrictEqual(noticeKinds(after.notices), ["pipelineFailed"])
        assert.deepStrictEqual(eventNames(after.events).sort(), [
          "gitlab.merge_request.pipelineFailed",
          "gitlab.merge_request.pipelineFinished",
        ])
        const [notice] = after.notices
        const entity = { kind: "gitlab.merge_request", id: "1042" }
        assert.deepStrictEqual(notice?.title, {
          key: "gitlab.notice.pipelineFailed.title",
          params: { reference: "team/api!42" },
        })
        assert.strictEqual(notice?.href, "/p/gitlab/mr/team/api!42")
        assert.strictEqual(notice?.level, "error")
        assert.deepStrictEqual(notice?.entity, entity)
        for (const event of after.events) {
          assert.deepStrictEqual(event.entity, entity)
          assert.deepStrictEqual(event.data, { pipeline: "failed" })
        }
        // Never the title, which a colleague wrote.
        assert.notInclude(JSON.stringify(after), "Fix login redirect")

        // The same failure read again, and read in full: nothing more.
        yield* core.RefreshDataSource({ id: SYNCED })
        yield* core.RefreshDataSource({})
        const again = yield* told
        assert.strictEqual(again.notices.length, 1)
        assert.strictEqual(again.events.length, 2)

        // Merged: it leaves my list, and that is told once.
        yield* fake.change(merged)
        yield* core.RefreshDataSource({ id: SYNCED })
        const gone = yield* told
        assert.deepStrictEqual(noticeKinds(gone.notices).sort(), ["merged", "pipelineFailed"])
        const gitlab = yield* pluginClient("gitlab", GitLabRpcs)
        const state = yield* until(gitlab.WatchMergeRequestViews(), () => true)
        assert.notInclude(
          itemsOf(state, "mine").map((item) => referenceOf(item.mergeRequest)),
          "team/api!42",
        )
      }).pipe(Effect.provide(app), Effect.scoped),
    60_000,
  )

  it.live(
    "read again in full after the cache is rebuilt, telling nobody of what changed meanwhile",
    () =>
      Effect.gen(function* () {
        const fake = yield* fakeGitLab
        const core = yield* coreClient
        yield* connect(fake.url)
        const before = yield* statusWhen(SYNCED, (one) => one.state === "ok")

        // A failure the cache never saw: what the rebuilt cache reads is where things stand.
        yield* fake.change((world, now) => pipelineFails(world, now, { reference: "team/api!38" }))
        yield* core.RebuildStore({ owner: "gitlab" })
        yield* statusWhen(
          SYNCED,
          (one) => one.state === "ok" && one.rows > 0 && (one.readAt ?? 0) > (before.readAt ?? 0),
        )
        yield* core.RefreshDataSource({ id: SYNCED })
        const after = yield* told
        assert.deepStrictEqual(after.notices, [])
        assert.deepStrictEqual(after.events, [])
        const info = yield* core.ListStoreInfo()
        const kinds = info.find((one) => one.owner === "gitlab")?.kinds ?? []
        assert.isAbove(kinds.find((one) => one.kind === "merge_request")?.rows ?? 0, 0)
        assert.isAbove(kinds.find((one) => one.kind === "discussion")?.rows ?? 0, 0)
        assert.isAbove(kinds.find((one) => one.kind === "pipeline")?.rows ?? 0, 0)
      }).pipe(Effect.provide(app), Effect.scoped),
    60_000,
  )

  it.live(
    "open no instance for a view I make: it lists the synced rows its filter keeps, telling nothing",
    () =>
      Effect.gen(function* () {
        const fake = yield* fakeGitLab
        const core = yield* coreClient
        const gitlab = yield* pluginClient("gitlab", GitLabRpcs)
        yield* connect(fake.url)

        const view = yield* gitlab.SaveMergeRequestView({
          id: null,
          name: "The web",
          filter: "project:team/web",
        })
        const state = yield* until(
          gitlab.WatchMergeRequestViews(),
          (now) => itemsOf(now, view.id).length > 0,
        )
        assert.deepStrictEqual(
          itemsOf(state, view.id)
            .map((item) => referenceOf(item.mergeRequest))
            .sort(),
          ["team/web!12", "team/web!9"],
        )
        const all = yield* until(core.WatchDataSources(), () => true)
        assert.deepStrictEqual(
          all.filter((one) => one.owner === "gitlab").map((one) => one.id),
          [SYNCED],
        )
        assert.deepStrictEqual((yield* told).notices, [])

        // Removed: the rows stay, the sync holds them.
        yield* gitlab.DeleteMergeRequestView({ id: view.id })
        const matches = yield* gitlab.ListMergeRequestMatches({ query: "team/web!9" })
        assert.deepStrictEqual(
          matches.map((item) => referenceOf(item.mergeRequest)),
          ["team/web!9"],
        )
      }).pipe(Effect.provide(app), Effect.scoped),
    60_000,
  )

  it.live(
    "mark a source failing while GitLab is down, keep its rows, and never say a wrong token",
    () =>
      Effect.gen(function* () {
        const fake = yield* fakeGitLab
        const core = yield* coreClient
        const gitlab = yield* pluginClient("gitlab", GitLabRpcs)
        yield* connect(fake.url)
        const held = (yield* statusWhen(SYNCED, (one) => one.state === "ok")).rows
        const listedOf = (state: GitLabState) =>
          itemsOf(state, "mine").length + itemsOf(state, "toReview").length
        const listed = listedOf(yield* until(gitlab.WatchMergeRequestViews(), () => true))
        assert.strictEqual(listed, 9)

        yield* fake.change(down)
        yield* core.RefreshDataSource({ id: SYNCED })
        const failing = yield* statusWhen(SYNCED, (one) => one.state === "failing")
        assert.strictEqual(keyOf(failing.message), "core.connections.read.unreachable")
        assert.strictEqual(failing.rows, held)
        const state = yield* until(gitlab.WatchMergeRequestViews(), () => true)
        assert.strictEqual(listedOf(state), listed)

        // GitLab back, a token it refuses: said as refused, never written anywhere.
        const wrong = "made-up-wrong-token-7f3a"
        yield* fake.change((world) => ({ ...world, down: false }))
        yield* core.SetPluginSecret({
          plugin: "gitlab",
          name: "token",
          value: Redacted.make(wrong),
        })
        yield* core.RefreshDataSource({ id: SYNCED })
        const refused = yield* statusWhen(
          SYNCED,
          (one) => keyOf(one.message) === "core.connections.read.refused",
        )
        assert.strictEqual(refused.rows, held)
        const check = yield* core.CheckPluginSettings({ plugin: "gitlab" })
        const all = yield* until(core.WatchDataSources(), () => true)
        const said = JSON.stringify({ all, check, told: yield* told, logged })
        assert.notInclude(said, wrong)
        assert.notInclude(said, FAKE_TOKEN)
      }).pipe(Effect.provide(app), Effect.scoped),
    60_000,
  )

  it.live(
    "tell nothing of someone else's that a broad query brings, then that I am to review it, once",
    () =>
      Effect.gen(function* () {
        const fake = yield* fakeGitLab
        const core = yield* coreClient
        const gitlab = yield* pluginClient("gitlab", GitLabRpcs)
        yield* connect(fake.url)
        yield* core.SetPluginSettings({
          plugin: "gitlab",
          values: { syncQueries: ["author:@me", "reviewer:@me", "project:team/api"] },
        })
        const held = yield* until(gitlab.WatchMergeRequestViews(), (state) =>
          state._tag === "Ready"
            ? state.synced.some((item) => referenceOf(item.mergeRequest) === "team/api!50")
            : false,
        )
        const mr50 = held._tag === "Ready" ? held.synced : []
        assert.strictEqual(
          mr50.find((item) => referenceOf(item.mergeRequest) === "team/api!50")?.mergeRequest.role,
          "other",
        )
        yield* statusWhen(SYNCED, (one) => one.state === "ok")

        // Bob's pipeline fails: I have no role on it, nothing is told.
        yield* fake.change((world, now) => pipelineFails(world, now, { reference: "team/api!50" }))
        yield* core.RefreshDataSource({ id: SYNCED })
        assert.deepStrictEqual((yield* told).events, [])

        // I am asked to review it: told once, however often it is read.
        yield* fake.change(reviewerAdded(50, Date.now()))
        yield* core.RefreshDataSource({ id: SYNCED })
        yield* core.RefreshDataSource({ id: SYNCED })
        const after = yield* told
        assert.deepStrictEqual(eventNames(after.events), ["gitlab.merge_request.toReview"])
        assert.deepStrictEqual(noticeKinds(after.notices), ["toReview"])
      }).pipe(Effect.provide(app), Effect.scoped),
    60_000,
  )

  it.live(
    "tell a reply in a thread once per read, never mine, never its words",
    () =>
      Effect.gen(function* () {
        const fake = yield* fakeGitLab
        const core = yield* coreClient
        yield* connect(fake.url)

        // I reply in Bob's thread on one of mine: no news.
        yield* fake.change((world, now) => threadReplied(world, now, { author: "camille" }))
        yield* core.RefreshDataSource({ id: SYNCED })
        assert.deepStrictEqual((yield* told).events, [])

        // Bob replies in it, then in another thread: one notice each read, about the merge request.
        yield* fake.change((world, now) =>
          threadReplied(world, now, { body: "A colleague's reply, never told." }),
        )
        yield* core.RefreshDataSource({ id: SYNCED })
        yield* core.RefreshDataSource({ id: SYNCED })
        const after = yield* told
        assert.deepStrictEqual(eventNames(after.events), ["gitlab.merge_request.threadReplied"])
        assert.deepStrictEqual(after.events[0]?.data, { discussion: "d7004", threads: 1, count: 1 })
        assert.deepStrictEqual(after.notices[0]?.title, {
          key: "gitlab.notice.threadReplied.title",
          params: { reference: "team/api!41", count: 1, threads: 1 },
        })
        assert.notInclude(JSON.stringify(after), "never told")

        // On one I review, a reply in a thread I opened is told.
        yield* fake.change((world, now) =>
          threadReplied(world, now, { reference: "team/api!35", discussion: "d7005" }),
        )
        yield* core.RefreshDataSource({ id: SYNCED })
        const review = yield* told
        assert.deepStrictEqual(
          review.notices
            .map((one) => (isTextKey(one.title) ? String(one.title.params?.reference) : ""))
            .sort(),
          ["team/api!35", "team/api!41"],
        )
      }).pipe(Effect.provide(app), Effect.scoped),
    60_000,
  )

  it.live(
    "tell commits pushed to one I review, and to one of mine only when someone else pushed",
    () =>
      Effect.gen(function* () {
        const fake = yield* fakeGitLab
        const core = yield* coreClient
        yield* connect(fake.url)

        // I push to mine: no news.
        yield* fake.change((world, now) => commitsPushed(world, now, { author: "camille" }))
        yield* core.RefreshDataSource({ id: SYNCED })
        assert.deepStrictEqual((yield* told).events, [])

        // Bob pushes to the one of his I review: told, with the heads and the count.
        yield* fake.change((world, now) =>
          commitsPushed(world, now, { reference: "team/api!35", count: 2 }),
        )
        yield* core.RefreshDataSource({ id: SYNCED })
        yield* core.RefreshDataSource({ id: SYNCED })
        const review = yield* told
        assert.deepStrictEqual(eventNames(review.events), ["gitlab.merge_request.commitsPushed"])
        const data = review.events[0]?.data ?? {}
        assert.strictEqual(data.commits, 2)
        assert.match(String(data.from), /^[0-9a-f]{8}$/)
        assert.match(String(data.to), /^[0-9a-f]{8}$/)
        assert.notStrictEqual(data.from, data.to)
        assert.deepStrictEqual(review.notices[0]?.title, {
          key: "gitlab.notice.commitsPushed.titleCount",
          params: { reference: "team/api!35", count: 2 },
        })

        // Bob pushes to mine: told too.
        yield* fake.change(commitsPushed)
        yield* core.RefreshDataSource({ id: SYNCED })
        const mine = yield* told
        assert.strictEqual(mine.events.length, 2)
        assert.include(
          mine.notices.map((one) => (isTextKey(one.title) ? one.title.params?.reference : null)),
          "team/api!42",
        )
      }).pipe(Effect.provide(app), Effect.scoped),
    60_000,
  )

  it.live(
    "tell a merge request closed again once it was opened again, each time",
    () =>
      Effect.gen(function* () {
        const fake = yield* fakeGitLab
        const core = yield* coreClient
        yield* connect(fake.url)
        const start = Date.now()
        yield* fake.change(stateSet(42, start + 1_000, "closed"))
        yield* core.RefreshDataSource({ id: SYNCED })
        yield* fake.change(stateSet(42, start + 2_000, "opened"))
        yield* core.RefreshDataSource({ id: SYNCED })
        yield* fake.change(stateSet(42, start + 3_000, "closed"))
        yield* core.RefreshDataSource({ id: SYNCED })
        const after = yield* told
        assert.deepStrictEqual(eventNames(after.events), [
          "gitlab.merge_request.closed",
          "gitlab.merge_request.closed",
        ])
      }).pipe(Effect.provide(app), Effect.scoped),
    60_000,
  )

  it.live(
    "follow a merge request opened by its reference once it was read, until a list holds it",
    () =>
      Effect.gen(function* () {
        const fake = yield* fakeGitLab
        const core = yield* coreClient
        const gitlab = yield* pluginClient("gitlab", GitLabRpcs)
        yield* connect(fake.url)

        // A reference to nothing opens nothing.
        yield* Effect.flip(gitlab.ListMergeRequest({ project: "team/api", iid: 999 }))
        assert.deepStrictEqual(yield* openedIds, [])

        // Bob's, which no list holds: followed while its page is read.
        const opened = dataSourceId("gitlab", "opened", "team/api!50")
        yield* gitlab.ListMergeRequest({ project: "team/api", iid: 50 })
        yield* statusWhen(opened, (one) => one.state === "ok")

        // My lists hold it now: they read it, and it is no longer followed apart.
        yield* fake.change(reviewerAdded(50, Date.now()))
        yield* core.RefreshDataSource({ id: SYNCED })
        yield* until(core.WatchDataSources(), (all) => !all.some((one) => one.id === opened))
        const gitlabState = yield* until(gitlab.WatchMergeRequestViews(), (state) =>
          itemsOf(state, "toReview").some(
            (item) => referenceOf(item.mergeRequest) === "team/api!50",
          ),
        )
        assert.strictEqual(gitlabState._tag, "Ready")
      }).pipe(Effect.provide(app), Effect.scoped),
    60_000,
  )

  it.live(
    "follow so many merge requests opened by their reference at most, the least read first out",
    () =>
      Effect.gen(function* () {
        const fake = yield* fakeGitLab
        const gitlab = yield* pluginClient("gitlab", GitLabRpcs)
        yield* connect(fake.url)
        const iids = Array.from({ length: OPENED_MAX + 1 }, (_, index) => 100 + index)
        // Someone else's merge requests, which no list of mine holds.
        yield* fake.change((world) => {
          const model = world.mergeRequests.find((mr) => mr.projectId === 1 && mr.iid === 50)
          if (model === undefined) return world
          return {
            ...world,
            mergeRequests: [
              ...world.mergeRequests,
              ...iids.map((iid) => ({
                ...model,
                id: 2000 + iid,
                iid,
                sourceBranch: `branch-${iid}`,
              })),
            ],
          }
        })
        for (const iid of iids) yield* gitlab.ListMergeRequest({ project: "team/api", iid })
        const ids = yield* openedIds
        assert.strictEqual(ids.length, OPENED_MAX)
        assert.notInclude(ids, dataSourceId("gitlab", "opened", "team/api!100"))
        assert.include(ids, dataSourceId("gitlab", "opened", `team/api!${100 + OPENED_MAX}`))
      }).pipe(Effect.provide(app), Effect.scoped),
    120_000,
  )
})
