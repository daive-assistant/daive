import { coreClient, pluginClient, saveSecret, until } from "@daive/sandbox/testing"
import { dataSourceId } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import { Effect } from "effect"
import { merged, pipelineFails } from "../src/sandbox/cues.ts"
import type { FakeMergeRequest, FakeWorld } from "../src/sandbox/state.ts"
import { FAKE_TOKEN } from "../src/sandbox/world.ts"
import { GitLabPlugin } from "../src/shared/plugin.ts"
import { fakeGitLab } from "./fakeGitLab.ts"
import { type StoredMergeRequest, withRefreshed } from "./refreshed.ts"

/**
 * One merge request read again alone (`readRows` of `synced` and `opened`): its six requests and
 * nothing else, the row a whole read gives, and a change told once whichever read finds it.
 */

const SYNCED = dataSourceId("gitlab", "synced", "all")

/** Connects the plugin to the fake, and waits until `synced` was read. */
const connect = (url: string) =>
  Effect.gen(function* () {
    const core = yield* coreClient
    yield* core.SetPluginSettings({ plugin: "gitlab", values: { url } })
    yield* saveSecret({ owner: "gitlab", name: "token", value: FAKE_TOKEN })
    yield* until(core.WatchDataSources(), (all) =>
      all.some((one) => one.id === SYNCED && one.state === "ok" && one.rows > 0),
    )
    yield* core.RefreshDataSource({ id: SYNCED })
  })

/** The kinds of what the plugin told me. */
const told = Effect.gen(function* () {
  const core = yield* coreClient
  const notices = yield* until(core.WatchNotifications(), () => true)
  return notices.filter((one) => one.source === "gitlab").map((one) => one.kind)
})

/** `team/api!<iid>` changed by `change`, stamped now. */
const moved =
  (iid: number, change: (mr: FakeMergeRequest, world: FakeWorld) => FakeMergeRequest) =>
  (world: FakeWorld, now: number): FakeWorld => ({
    ...world,
    mergeRequests: world.mergeRequests.map((mr) =>
      mr.projectId === 1 && mr.iid === iid
        ? { ...change(mr, world), updatedAt: new Date(now).toISOString() }
        : mr,
    ),
  })

/** The six requests of a merge request read in full, without their queries, in no order. */
const SIX = (iid: number, project: string) =>
  ["", "/approval_state", "/approvals", "/diffs", "/discussions", "/reviewers"].map(
    (rest) => `/api/v4/projects/${project}/merge_requests/${iid}${rest}`,
  )

const pathsOf = (requests: ReadonlyArray<{ readonly url: string }>) =>
  requests.map((one) => one.url.split("?")[0]).sort()

/** A row without what the lists said of it (`summary`), which only a read of the lists knows. */
const withoutSummary = (stored: StoredMergeRequest | null) =>
  stored === null ? null : { ...stored, data: { ...stored.data, summary: null } }

describe("a merge request read again alone", () => {
  it.live("costs its six requests, gives the row a whole read gives, and is told once", () =>
    withRefreshed((refreshed) =>
      Effect.gen(function* () {
        const fake = yield* fakeGitLab
        const core = yield* coreClient
        yield* connect(fake.url)
        yield* fake.change(pipelineFails)

        const before = fake.requests.length
        const alone = yield* refreshed("1042")
        assert.deepStrictEqual(pathsOf(fake.requests.slice(before)), SIX(42, "1"))
        assert.isTrue(alone.held)
        assert.strictEqual(alone.resolved?.pipeline, "failed")
        assert.notDeepEqual(alone.after, alone.before)
        assert.deepStrictEqual(yield* told, ["pipelineFailed"])

        // The whole read finds the same row, and tells nothing again.
        yield* core.RefreshDataSource({ id: SYNCED })
        const whole = yield* refreshed("1042")
        assert.isNotNull(whole.before)
        assert.deepStrictEqual(withoutSummary(whole.before), withoutSummary(alone.after))
        // Read alone after the lists, it keeps what they said of it.
        assert.deepStrictEqual(whole.after, whole.before)
        assert.deepStrictEqual(yield* told, ["pipelineFailed"])
      }),
    ),
  )

  it.live("leaves the sync once merged, or once no query keeps it, as the lists have it", () =>
    withRefreshed((refreshed) =>
      Effect.gen(function* () {
        const fake = yield* fakeGitLab
        const core = yield* coreClient
        yield* fake.change(moved(50, (mr, world) => ({ ...mr, reviewers: [world.me] })))
        yield* connect(fake.url)

        yield* fake.change(merged)
        const gone = yield* refreshed("1042")
        assert.isTrue(gone.held)
        assert.isNull(gone.after)
        assert.deepStrictEqual(yield* told, ["merged"])

        // I no longer review it: none of my queries keeps it.
        yield* fake.change(moved(50, (mr) => ({ ...mr, reviewers: [] })))
        const left = yield* refreshed("1050")
        assert.isNotNull(left.before)
        assert.isNull(left.after)
        yield* core.RefreshDataSource({ id: SYNCED })
        assert.isFalse((yield* refreshed("1050")).held)
        assert.deepStrictEqual(yield* told, ["merged"])
      }),
    ),
  )

  it.live("costs as much when it is followed by its reference, and no list is read", () =>
    withRefreshed((refreshed) =>
      Effect.gen(function* () {
        const fake = yield* fakeGitLab
        const core = yield* coreClient
        const gitlab = yield* pluginClient(GitLabPlugin)
        yield* connect(fake.url)
        yield* gitlab.ListMergeRequest({ project: "team/api", iid: 50 })
        const opened = dataSourceId("gitlab", "opened", "team/api!50")
        yield* until(core.WatchDataSources(), (all) =>
          all.some((one) => one.id === opened && one.state === "ok"),
        )

        yield* fake.change(moved(50, (mr) => ({ ...mr, title: "Another title" })))
        const before = fake.requests.length
        const alone = yield* refreshed("1050")
        assert.deepStrictEqual(pathsOf(fake.requests.slice(before)), SIX(50, "team%2Fapi"))
        assert.propertyVal(alone.after?.data.mergeRequest, "title", "Another title")

        yield* core.RefreshDataSource({ id: opened })
        assert.deepStrictEqual((yield* refreshed("1050")).before, alone.after)
      }),
    ),
  )
})
