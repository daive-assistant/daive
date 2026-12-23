import { fileURLToPath } from "node:url"
import {
  coreClient,
  pluginClient,
  saveSecret,
  serveFake,
  TestApp,
  until,
} from "@daive/sandbox/testing"
import { type DataSourceStatus, dataSourceId } from "@daive/sdk/contracts"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import { Effect, FileSystem, SubscriptionRef } from "effect"
import linear from "../src/sandbox/index.ts"
import {
  ASKED_KEY,
  Asked,
  FAKE_KEY,
  FakeLinear,
  initialWorld,
  MANY,
  many,
  WORLD_KEY,
} from "../src/sandbox/world.ts"
import { COPY_PAGES } from "../src/server/domain/copy.ts"
import { LinearPlugin, type LinearState } from "../src/shared/index.ts"

/** The plugin's folder, as a project lists it. */
const PLUGIN = fileURLToPath(new URL("..", import.meta.url))

const SYNCED = dataSourceId("linear", "synced", "all")

/** The sandbox's fake Linear, served for the test, its world and what it was asked at hand. */
const fakeLinear = Effect.gen(function* () {
  const fake = yield* serveFake(linear)
  const world = yield* fake.store.ref(WORLD_KEY, FakeLinear, () => initialWorld(Date.now()))
  const asked = yield* fake.store.ref(ASKED_KEY, Asked, () => [])
  return { ...fake, world, asked }
})

/** The plugin pointed at the fake, its key in the vault (in memory: set again on each start). */
const connect = (url: string) =>
  Effect.gen(function* () {
    const core = yield* coreClient
    yield* core.SetPluginSettings({ plugin: "linear", values: { url: `${url}/graphql` } })
    yield* saveSecret({ owner: "linear", name: "apiKey", value: FAKE_KEY })
  })

const syncOf = (state: LinearState) => (state._tag === "Ready" ? state.sync : null)

/** The plugin's state once the copy is whole: `count` issues, read live. */
const copied = (count: number) =>
  Effect.gen(function* () {
    const plugin = yield* pluginClient(LinearPlugin)
    return yield* until(plugin.WatchLinear(), (state) => {
      const sync = syncOf(state)
      return sync !== null && sync.phase === "live" && sync.copied === count
    })
  })

/** The status of `synced` once `when` accepts it. */
const statusWhen = (when: (status: DataSourceStatus) => boolean) =>
  Effect.gen(function* () {
    const core = yield* coreClient
    const all = yield* until(core.WatchDataSources(), (all) =>
      all.some((one) => one.id === SYNCED && when(one)),
    )
    return all.find((one) => one.id === SYNCED) as DataSourceStatus
  })

/** A home kept across the two apps of a test: a restart. */
const home = FileSystem.FileSystem.pipe(
  Effect.flatMap((fs) => fs.makeTempDirectoryScoped({ prefix: "daive-linear-test-" })),
  Effect.provide(NodeServices.layer),
  Effect.orDie,
)

describe("the copy of Linear", () => {
  it.live("copies my teams' issues, then reads only what changed, a restart included", () =>
    Effect.gen(function* () {
      const fake = yield* fakeLinear
      const folder = yield* home

      yield* Effect.gen(function* () {
        yield* connect(fake.url)
        const state = yield* copied(60)
        assert.strictEqual(state._tag === "Ready" ? state.me?.handle : null, "ada")
        assert.deepStrictEqual(syncOf(state)?.teams, ["ENG", "WEB"])
        // The key leaves for Linear alone, as Linear wants it: no `Bearer`.
        assert.isTrue(fake.requests.every((one) => one.headers.authorization === FAKE_KEY))
      }).pipe(Effect.scoped, Effect.provide(TestApp({ plugins: [PLUGIN], home: folder })))

      const before = (yield* SubscriptionRef.get(fake.asked)).length
      yield* Effect.gen(function* () {
        const core = yield* coreClient
        yield* connect(fake.url)
        const was = yield* statusWhen(() => true)
        yield* core.RefreshDataSource({ id: SYNCED })
        yield* statusWhen((one) => one.state === "ok" && (one.readAt ?? 0) > (was.readAt ?? 0))
        yield* copied(60)
      }).pipe(Effect.scoped, Effect.provide(TestApp({ plugins: [PLUGIN], home: folder })))

      // Started again, it asks Linear what changed since its last pass, and copies nothing again.
      const after = (yield* SubscriptionRef.get(fake.asked))
        .slice(before)
        .map((one) => one.operation)
      assert.include(after, "IssueChanges")
      assert.notInclude(after, "CopyIssues")
      assert.notInclude(after, "Teams")
    }),
  )

  it.live("goes on copying from where it stopped, after a restart", () =>
    Effect.gen(function* () {
      const fake = yield* fakeLinear
      const folder = yield* home
      // 1,260 issues: 26 pages. Mine are one page, the first batch ten: the second fails.
      yield* SubscriptionRef.update(fake.world, (world) => ({
        ...many(world, Date.now()),
        copyPagesLeft: 1 + COPY_PAGES + 2,
      }))

      yield* Effect.gen(function* () {
        yield* connect(fake.url)
        yield* statusWhen((one) => one.state === "failing")
        const plugin = yield* pluginClient(LinearPlugin)
        const state = yield* until(plugin.WatchLinear(), (state) => syncOf(state)?.phase === "copy")
        assert.isAtLeast(syncOf(state)?.copied ?? 0, COPY_PAGES * 50)
      }).pipe(Effect.scoped, Effect.provide(TestApp({ plugins: [PLUGIN], home: folder })))

      const asked = yield* SubscriptionRef.get(fake.asked)
      yield* SubscriptionRef.update(fake.world, (world) => ({ ...world, copyPagesLeft: null }))

      yield* Effect.gen(function* () {
        const core = yield* coreClient
        yield* connect(fake.url)
        yield* statusWhen(() => true)
        yield* core.RefreshDataSource({ id: SYNCED })
        yield* copied(60 + MANY)
      }).pipe(Effect.scoped, Effect.provide(TestApp({ plugins: [PLUGIN], home: folder })))

      // The first page asked after the restart is the one the failed batch began with.
      const resumed = (yield* SubscriptionRef.get(fake.asked))
        .slice(asked.length)
        .find((one) => one.operation === "CopyIssues")
      assert.isNotNull(resumed?.after ?? null)
      assert.strictEqual(
        resumed?.after,
        asked.filter((one) => one.operation === "CopyIssues")[1 + COPY_PAGES]?.after,
      )
    }),
  )
})
