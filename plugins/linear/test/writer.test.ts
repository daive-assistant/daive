import { fileURLToPath } from "node:url"
import {
  coreClient,
  pluginClient,
  serveFake,
  TestApp,
  textKeyOf,
  until,
} from "@daive/sandbox/testing"
import { Refused } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import { Effect, Redacted, SubscriptionRef } from "effect"
import linear from "../src/sandbox/index.ts"
import {
  ASKED_KEY,
  Asked,
  FAKE_KEY,
  FakeLinear,
  initialWorld,
  WORLD_KEY,
} from "../src/sandbox/world.ts"
import { type IssueChange, LinearPlugin, type LinearState } from "../src/shared/index.ts"

/** The plugin's folder, as a project lists it. */
const PLUGIN = fileURLToPath(new URL("..", import.meta.url))

const fakeLinear = Effect.gen(function* () {
  const fake = yield* serveFake(linear)
  const world = yield* fake.store.ref(WORLD_KEY, FakeLinear, () => initialWorld(Date.now()))
  return { ...fake, world }
})

/** The plugin pointed at the fake, its key in the vault, writing on or off. */
const connect = (url: string, allowWrites: boolean) =>
  Effect.gen(function* () {
    const core = yield* coreClient
    yield* core.SetPluginSettings({
      plugin: "linear",
      values: { url: `${url}/graphql`, allowWrites },
    })
    yield* core.SetPluginSecret({
      plugin: "linear",
      name: "apiKey",
      value: Redacted.make(FAKE_KEY),
    })
  })

const readyOf = (state: LinearState) => (state._tag === "Ready" ? state : null)

/** Once the copy is whole. */
const copied = Effect.gen(function* () {
  const plugin = yield* pluginClient(LinearPlugin)
  return yield* until(plugin.WatchLinear(), (state) => {
    const ready = readyOf(state)
    return ready !== null && ready.sync.phase === "live" && ready.sync.copied === 60
  })
})

const ENG = "team-eng"
const TODO = `${ENG}-state-todo`
const PROGRESS = `${ENG}-state-progress`

/** `ENG-40` from Todo to In Progress, as I had it in front of me. */
const START_40: IssueChange = {
  id: "issue-eng-40",
  expect: { state: TODO },
  set: { state: PROGRESS },
}

/** The mutations the fake took, by operation. */
const mutationsOf = (fake: { readonly writes: ReadonlyArray<{ readonly kind: string }> }) =>
  fake.writes.map((one) => one.kind)

describe("my writes to Linear", () => {
  it.live("two tabs change the same state: one done, one moved, one mutation", () =>
    Effect.gen(function* () {
      const fake = yield* fakeLinear
      yield* connect(fake.url, true)
      yield* copied
      const plugin = yield* pluginClient(LinearPlugin)
      const [first, second] = yield* Effect.all(
        [
          plugin.ApplyIssueChanges({ changes: [START_40] }),
          plugin.ApplyIssueChanges({ changes: [START_40] }),
        ],
        { concurrency: "unbounded" },
      )
      const outcomes = [first?.[0]?.outcome, second?.[0]?.outcome].sort()
      assert.deepStrictEqual(outcomes, ["done", "moved"])
      const moved = [first?.[0], second?.[0]].find((one) => one?.outcome === "moved")
      assert.strictEqual(textKeyOf(moved?.message ?? { literal: "" }), "linear.write.moved.state")
      assert.deepStrictEqual(mutationsOf(fake), ["issueUpdate"])
      // Linear says it now, and the copy reads it.
      const world = yield* SubscriptionRef.get(fake.world)
      assert.strictEqual(world.issues.find((one) => one.id === START_40.id)?.state, PROGRESS)
      yield* until(plugin.WatchIssues({ view: "all", filter: "key:ENG-40" }), (page) =>
        page.items.some((one) => one.issue.state.id === PROGRESS),
      )
      // Undo: the inverse change, through the same gate.
      const [undone] = yield* plugin.ApplyIssueChanges({
        changes: [{ id: START_40.id, expect: { state: PROGRESS }, set: { state: TODO } }],
      })
      assert.strictEqual(undone?.outcome, "done")
      assert.deepStrictEqual(mutationsOf(fake), ["issueUpdate", "issueUpdate"])
    }).pipe(Effect.scoped, Effect.provide(TestApp({ plugins: [PLUGIN] }))),
  )

  it.live("says plainly when Linear did not answer, and never sends again", () =>
    Effect.gen(function* () {
      const fake = yield* fakeLinear
      yield* connect(fake.url, true)
      yield* copied
      const plugin = yield* pluginClient(LinearPlugin)
      // Not taken, not answered: reading again does not show it.
      yield* SubscriptionRef.update(fake.world, (world) => ({
        ...world,
        unanswered: "lost" as const,
      }))
      const [lost] = yield* plugin.ApplyIssueChanges({ changes: [START_40] })
      assert.strictEqual(lost?.outcome, "unknown")
      assert.strictEqual(textKeyOf(lost?.message ?? { literal: "" }), "linear.write.unknown")
      assert.deepStrictEqual(mutationsOf(fake), [])
      // Taken, not answered: reading again shows it, so it is done.
      yield* SubscriptionRef.update(fake.world, (world) => ({
        ...world,
        unanswered: "kept" as const,
      }))
      const [kept] = yield* plugin.ApplyIssueChanges({ changes: [START_40] })
      assert.strictEqual(kept?.outcome, "done")
      assert.deepStrictEqual(mutationsOf(fake), ["issueUpdate"])
    }).pipe(Effect.scoped, Effect.provide(TestApp({ plugins: [PLUGIN] }))),
  )

  it.live("refuses while writing is off, and learns a team the key cannot write in", () =>
    Effect.gen(function* () {
      const fake = yield* fakeLinear
      yield* connect(fake.url, false)
      yield* copied
      const plugin = yield* pluginClient(LinearPlugin)
      const off = yield* plugin.ApplyIssueChanges({ changes: [START_40] }).pipe(Effect.flip)
      assert.instanceOf(off, Refused)
      assert.strictEqual(textKeyOf((off as Refused).message), "linear.write.off")
      const comment = yield* plugin
        .AddIssueComment({ id: START_40.id, body: "On it." })
        .pipe(Effect.flip)
      assert.strictEqual(textKeyOf((comment as Refused).message), "linear.write.off")
      assert.deepStrictEqual(mutationsOf(fake), [])

      const core = yield* coreClient
      yield* core.SetPluginSettings({ plugin: "linear", values: { allowWrites: true } })
      yield* SubscriptionRef.update(fake.world, (world) => ({ ...world, readOnly: true }))
      const [forbidden] = yield* plugin.ApplyIssueChanges({ changes: [START_40] })
      assert.strictEqual(forbidden?.outcome, "refused")
      assert.strictEqual(textKeyOf(forbidden?.message ?? { literal: "" }), "linear.write.readOnly")
      yield* until(plugin.WatchLinear(), (state) =>
        (readyOf(state)?.writes.readOnlyTeams ?? []).includes("ENG"),
      )
      // Known now: refused before the issue is even read again.
      const log = yield* fake.store.ref(ASKED_KEY, Asked, () => [])
      const reads = Effect.map(
        SubscriptionRef.get(log),
        (asked) => asked.filter((one) => one.operation === "IssuesById").length,
      )
      const before = yield* reads
      const [again] = yield* plugin.ApplyIssueChanges({ changes: [START_40] })
      assert.strictEqual(again?.outcome, "refused")
      assert.strictEqual(yield* reads, before)
    }).pipe(Effect.scoped, Effect.provide(TestApp({ plugins: [PLUGIN] }))),
  )

  it.live("comments as I wrote it, and creates an issue", () =>
    Effect.gen(function* () {
      const fake = yield* fakeLinear
      yield* connect(fake.url, true)
      yield* copied
      const plugin = yield* pluginClient(LinearPlugin)
      yield* plugin.AddIssueComment({ id: "issue-eng-7", body: "cc @ana, see this." })
      const created = yield* plugin.CreateIssue({
        team: "ENG",
        title: "Export as JSON",
        description: "",
        parent: "ENG-31",
      })
      assert.strictEqual(created.key, "ENG-46")
      assert.deepStrictEqual(mutationsOf(fake), ["commentCreate", "issueCreate"])
      const world = yield* SubscriptionRef.get(fake.world)
      // Mine leaves as it is.
      assert.strictEqual(world.comments?.[0]?.body, "cc @ana, see this.")
      assert.strictEqual(
        world.issues.find((one) => one.title === "Export as JSON")?.parent,
        "issue-eng-31",
      )
      yield* until(
        plugin.WatchIssues({ view: "all", filter: "key:ENG-46" }),
        (page) => page.total === 1,
      )
    }).pipe(Effect.scoped, Effect.provide(TestApp({ plugins: [PLUGIN] }))),
  )
})
