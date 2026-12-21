import { fileURLToPath } from "node:url"
import {
  coreClient,
  pluginClient,
  SandboxTestApp,
  sandboxClient,
  serveFake,
  TestApp,
  until,
} from "@daive/sandbox/testing"
import {
  type CatalogSnapshot,
  type DaiveEvent,
  dataSourceId,
  isTextKey,
  type LaunchPlan,
  type Notification,
  plan,
  type ReadState,
  readKeyOf,
  type Session,
  subjectKey,
  type TargetLookup,
  type Workspace,
} from "@daive/sdk/contracts"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import { Clock, Effect, FileSystem, Redacted, SubscriptionRef } from "effect"
import linear from "../src/sandbox/index.ts"
import {
  FAKE_KEY,
  FakeLinear,
  initialWorld,
  issueAssigned,
  issueCommented,
  issueStateChanged,
  issueUnblocked,
  WORLD_KEY,
} from "../src/sandbox/world.ts"
import { ISSUE_KIND, LinearPlugin, type LinearState } from "../src/shared/index.ts"

/** The plugin's folder, as a project lists it. */
const PLUGIN = fileURLToPath(new URL("..", import.meta.url))

/** The project of the example, whose sandbox the last test runs (on a home of its own). */
const PROJECT = fileURLToPath(new URL("../../../examples/linear", import.meta.url))

const SYNCED = dataSourceId("linear", "synced", "all")

const fakeLinear = Effect.gen(function* () {
  const fake = yield* serveFake(linear)
  const world = yield* fake.store.ref(WORLD_KEY, FakeLinear, () => initialWorld(Date.now()))
  return { ...fake, world }
})

/** The plugin pointed at the fake, writing on, its key in the vault. */
const connect = (url: string) =>
  Effect.gen(function* () {
    const core = yield* coreClient
    yield* core.SetPluginSettings({
      plugin: "linear",
      values: { url: `${url}/graphql`, allowWrites: true },
    })
    yield* core.SetPluginSecret({
      plugin: "linear",
      name: "apiKey",
      value: Redacted.make(FAKE_KEY),
    })
  })

const readyOf = (state: LinearState) => (state._tag === "Ready" ? state : null)

/** Once the copy is whole and live: only a live pass tells. */
const copied = Effect.gen(function* () {
  const plugin = yield* pluginClient(LinearPlugin)
  return yield* until(plugin.WatchLinear(), (state) => {
    const ready = readyOf(state)
    return ready !== null && ready.sync.phase === "live" && ready.sync.copied === 60
  })
})

/** Linear changes (a cue's change of the fake's world), then the plugin reads it. */
const happens = (
  world: SubscriptionRef.SubscriptionRef<FakeLinear>,
  change: (world: FakeLinear, now: number) => FakeLinear,
) =>
  Effect.gen(function* () {
    yield* SubscriptionRef.update(world, (held) => change(held, Date.now()))
    const core = yield* coreClient
    yield* core.RefreshDataSource({ id: SYNCED })
  })

const eventsNamed = (events: ReadonlyArray<DaiveEvent>, name: string) =>
  events.filter((one) => one.name === `linear.issue.${name}`)

/** The events of one name, once there are `count` of them. */
const eventsOf = (name: string, count: number) =>
  Effect.gen(function* () {
    const core = yield* coreClient
    const view = yield* until(
      core.WatchEvents({ filter: { owner: "linear" } }),
      (view) => eventsNamed(view.events, name).length >= count,
    )
    return eventsNamed(view.events, name)
  })

/** The notices the plugin told, of `kind` (all without it), now. */
const noticesOf = (kind?: string) =>
  Effect.gen(function* () {
    const core = yield* coreClient
    const all = yield* until(core.WatchNotifications(), () => true)
    return all.filter(
      (one: Notification) => one.source === "linear" && (kind === undefined || one.kind === kind),
    )
  })

/** The notices of `kind`, once there are `count` of them. */
const noticesWhen = (kind: string, count: number) =>
  Effect.gen(function* () {
    const core = yield* coreClient
    const all = yield* until(
      core.WatchNotifications(),
      (all) =>
        all.filter((one: Notification) => one.source === "linear" && one.kind === kind).length >=
        count,
    )
    return all.filter((one: Notification) => one.source === "linear" && one.kind === kind)
  })

const keyOfTitle = (notice: Notification) =>
  isTextKey(notice.title) ? String(notice.title.params?.key ?? "") : ""

describe("what Linear tells", () => {
  it.live("an issue that is unblocked notifies once, and what is told again is not", () =>
    Effect.gen(function* () {
      const fake = yield* fakeLinear
      yield* connect(fake.url)
      yield* copied

      // Ana completes ENG-40: ENG-41, which it blocked, is mine and free.
      yield* happens(fake.world, issueUnblocked)
      const told = yield* noticesWhen("unblocked", 1)
      assert.deepStrictEqual(told.map(keyOfTitle), ["ENG-41"])
      assert.strictEqual(told[0]?.href, "/p/linear/issue/ENG-41")
      const events = yield* eventsOf("unblocked", 1)
      assert.strictEqual(events.length, 1)
      assert.deepStrictEqual(events[0]?.entity, LinearPlugin.entityOf("issue", "issue-eng-41"))
      assert.isUndefined(events[0]?.scope?.byDaive)
      // The state change itself is recorded, and told to nobody.
      assert.strictEqual((yield* eventsOf("completed", 1)).length, 1)
      assert.strictEqual((yield* eventsOf("stateChanged", 1)).length, 1)
      assert.deepStrictEqual(
        (yield* noticesOf()).map((one) => one.kind),
        ["unblocked"],
      )

      // Read again, and again after another change: nothing is told twice.
      const core = yield* coreClient
      yield* core.RefreshDataSource({ id: SYNCED })
      yield* happens(fake.world, issueStateChanged)
      yield* eventsOf("stateChanged", 2)
      yield* core.RefreshDataSource({ id: SYNCED })
      assert.strictEqual((yield* eventsOf("unblocked", 1)).length, 1)
      assert.deepStrictEqual(
        (yield* noticesOf()).map((one) => one.kind),
        ["unblocked"],
      )
    }).pipe(Effect.scoped, Effect.provide(TestApp({ plugins: [PLUGIN] }))),
  )

  it.live("a change Daive made is recorded as its own and told to nobody", () =>
    Effect.gen(function* () {
      const fake = yield* fakeLinear
      yield* connect(fake.url)
      yield* copied
      const plugin = yield* pluginClient(LinearPlugin)
      const core = yield* coreClient

      // I assign ENG-45 to me: Linear changes it, and the next read finds it changed.
      const [done] = yield* plugin.ApplyIssueChanges({
        changes: [
          { id: "issue-eng-45", expect: { assignee: null }, set: { assignee: "user-ada" } },
        ],
      })
      assert.strictEqual(done?.outcome, "done")
      yield* core.RefreshDataSource({ id: SYNCED })
      const ours = yield* eventsOf("assigned", 1)
      assert.deepStrictEqual(ours[0]?.scope?.byDaive, true)

      // Once that read is in, the mark is gone: what Ana does next is news, told after it.
      yield* happens(fake.world, issueCommented)
      yield* noticesWhen("commented", 1)
      assert.deepStrictEqual(
        (yield* noticesOf()).map((one) => one.kind),
        ["commented"],
      )
    }).pipe(Effect.scoped, Effect.provide(TestApp({ plugins: [PLUGIN] }))),
  )

  it.live("a comment Linear notifies me of is told once, by its notification", () =>
    Effect.gen(function* () {
      const fake = yield* fakeLinear
      yield* connect(fake.url)
      yield* copied

      yield* happens(fake.world, issueCommented)
      const told = yield* noticesWhen("commented", 1)
      assert.deepStrictEqual(told.map(keyOfTitle), ["ENG-7"])
      const events = yield* eventsOf("commented", 1)
      assert.strictEqual(events[0]?.key, "notification-1")
      // Read again: Linear still lists it, and it is not told again.
      const core = yield* coreClient
      yield* core.RefreshDataSource({ id: SYNCED })
      yield* happens(fake.world, issueAssigned)
      yield* noticesWhen("assigned", 1)
      assert.strictEqual((yield* noticesOf("commented")).length, 1)
      assert.strictEqual((yield* eventsOf("commented", 1)).length, 1)
    }).pipe(Effect.scoped, Effect.provide(TestApp({ plugins: [PLUGIN] }))),
  )

  it.live("what the hourly check reads again is told, once, as any live pass", () => {
    // The app's clock, moved forward at will: the hour of the check passes in a moment.
    let ahead = 0
    return Effect.gen(function* () {
      const live = yield* Clock.Clock
      const now = () => live.currentTimeMillisUnsafe() + ahead
      const moved: Clock.Clock = {
        currentTimeMillisUnsafe: now,
        currentTimeMillis: Effect.sync(now),
        currentTimeNanosUnsafe: () => BigInt(now()) * 1_000_000n,
        currentTimeNanos: Effect.sync(() => BigInt(now()) * 1_000_000n),
        monotonicTimeNanosUnsafe: () => live.monotonicTimeNanosUnsafe(),
        monotonicTimeNanos: live.monotonicTimeNanos,
        sleep: (duration) => live.sleep(duration),
      }
      yield* Effect.gen(function* () {
        const fake = yield* fakeLinear
        yield* connect(fake.url)
        yield* copied

        // Ana completes ENG-40 and comments on ENG-7; the next read is the hourly check.
        yield* SubscriptionRef.update(fake.world, (world) =>
          issueCommented(issueUnblocked(world, Date.now()), Date.now()),
        )
        ahead = 61 * 60_000
        const core = yield* coreClient
        yield* core.RefreshDataSource({ id: SYNCED })
        assert.deepStrictEqual((yield* noticesWhen("unblocked", 1)).map(keyOfTitle), ["ENG-41"])
        assert.deepStrictEqual((yield* noticesWhen("commented", 1)).map(keyOfTitle), ["ENG-7"])
        assert.strictEqual((yield* eventsOf("completed", 1)).length, 1)

        // The live passes after it find nothing new: once is once.
        yield* core.RefreshDataSource({ id: SYNCED })
        yield* SubscriptionRef.update(fake.world, (world) => issueAssigned(world, now()))
        yield* core.RefreshDataSource({ id: SYNCED })
        yield* noticesWhen("assigned", 1)
        assert.strictEqual((yield* noticesOf("unblocked")).length, 1)
        assert.strictEqual((yield* noticesOf("commented")).length, 1)
        assert.strictEqual((yield* eventsOf("completed", 1)).length, 1)
      }).pipe(
        Effect.scoped,
        Effect.provide(TestApp({ plugins: [PLUGIN] })),
        Effect.provideService(Clock.Clock, moved),
      )
    })
  })

  it.live("tells five at most in a read, then says how many issues it did not", () =>
    Effect.gen(function* () {
      const fake = yield* fakeLinear
      yield* connect(fake.url)
      yield* copied

      // Eight issues of ENG that nobody had are given to me at once.
      const eight = [3, 4, 5, 6, 8, 10, 11, 13].map((n) => `issue-eng-${n}`)
      yield* happens(fake.world, (world, now) => ({
        ...world,
        issues: world.issues.map((issue) =>
          eight.includes(issue.id)
            ? { ...issue, assignee: world.me, updatedAt: new Date(now).toISOString() }
            : issue,
        ),
      }))
      const told = yield* noticesWhen("more", 1)
      assert.strictEqual(told.length, 1)
      const title = told[0]?.title
      assert.deepStrictEqual(title !== undefined && isTextKey(title) ? title.params : null, {
        count: 3,
      })
      assert.strictEqual((yield* noticesOf("assigned")).length, 5)
      // All eight were recorded, whatever was told.
      assert.strictEqual((yield* eventsOf("assigned", 8)).length, 8)
    }).pipe(Effect.scoped, Effect.provide(TestApp({ plugins: [PLUGIN] }))),
  )
})

/** `Start` on an issue: the core's isolated session, which plays `works-on-issue` here. */
const START = "session:isolated"

const ENG_31 = { kind: ISSUE_KIND, id: "issue-eng-31" }

/** Launches `Start` on `ENG-31` in the folder `app`, as the launch dialog does. */
const startEng31 = Effect.gen(function* () {
  const core = yield* coreClient
  const snapshot = yield* until(core.WatchCatalog(), (it: CatalogSnapshot) =>
    it.launchables.some((one) => subjectKey(one.subject) === START),
  )
  const launchable = snapshot.launchables.find((one) => subjectKey(one.subject) === START)
  if (launchable === undefined) return yield* Effect.die("Start is not launchable")
  const found = yield* core.ListTargets({ refs: [ENG_31] })
  const targets = found.flatMap((one: TargetLookup) => (one._tag === "Found" ? [one.snapshot] : []))
  const workspaces = yield* until(core.WatchWorkspaces(), (all) => all.length >= 2)
  const app = workspaces.find((one: Workspace) => one.name === "app")
  if (app === undefined) return yield* Effect.die("no folder app")
  const choices = { inputs: {}, workspace: app.id }
  let reads: Record<string, ReadState> = {}
  const planNow = (): LaunchPlan =>
    plan({ launchable, targets, kinds: snapshot.targetKinds, workspaces, reads, choices })
  let planned = planNow()
  while (planned.reads.length > 0) {
    const asked = planned.reads
    const results = yield* core.ListLaunchReads({ reads: asked })
    reads = {
      ...reads,
      ...Object.fromEntries(results.map((one) => [one.key, one.state])),
      ...Object.fromEntries(
        asked
          .filter((one) => !results.some((result) => result.key === readKeyOf(one)))
          .map((one) => [readKeyOf(one), { _tag: "Failed", reason: { literal: "" } } as const]),
      ),
    }
    planned = planNow()
  }
  if (planned.request === null) return yield* Effect.die(JSON.stringify(planned.needs))
  return (yield* core.Launch({ request: planned.request })).run
})

describe("what Linear tells of an issue under an agent", () => {
  it.live(
    "a cancel while a session works is one drift, one event and one notice, once",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const home = yield* fs.realPath(
          yield* fs.makeTempDirectoryScoped({ prefix: "daive-linear-notices-" }),
        )
        yield* Effect.gen(function* () {
          const core = yield* coreClient
          const sandbox = yield* sandboxClient
          const plugin = yield* pluginClient(LinearPlugin)
          yield* until(plugin.WatchIssues({ view: "all", filter: "" }), (page) => page.total === 60)
          const run = yield* startEng31
          yield* until(core.WatchSessions(), (sessions: ReadonlyArray<Session>) =>
            sessions.some((one) => one.run === run.id && one.status === "waiting"),
          )

          // Ana cancels it in Linear while the session is on it.
          yield* sandbox.Happen({ cue: "issue-canceled" })
          yield* until(
            plugin.WatchIssues({ view: "all", filter: "" }),
            (page) => page.items.find((one) => one.issue.key === "ENG-31")?.drift != null,
          )
          const events = yield* eventsOf("changedUnderWork", 1)
          assert.strictEqual(events.length, 1)
          assert.deepStrictEqual(events[0]?.data, { fields: ["state"] })
          assert.deepStrictEqual(events[0]?.entity, LinearPlugin.entityOf("issue", ENG_31.id))
          const told = yield* noticesWhen("changedUnderWork", 1)
          assert.deepStrictEqual(told.map(keyOfTitle), ["ENG-31"])
          // The state change is recorded for the rules, and told to nobody.
          assert.strictEqual((yield* eventsOf("canceled", 1)).length, 1)
          assert.deepStrictEqual(
            (yield* noticesOf()).map((one) => one.kind),
            ["changedUnderWork"],
          )

          // Read again, and after another change of Linear: once is once.
          yield* core.RefreshDataSource({ id: SYNCED })
          yield* sandbox.Happen({ cue: "issue-state-changed" })
          yield* eventsOf("stateChanged", 2)
          assert.strictEqual((yield* eventsOf("changedUnderWork", 1)).length, 1)
          assert.strictEqual((yield* noticesOf("changedUnderWork")).length, 1)
        }).pipe(Effect.provide(SandboxTestApp({ project: PROJECT, home, seed: "ready" })))
      }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
    120_000,
  )
})
