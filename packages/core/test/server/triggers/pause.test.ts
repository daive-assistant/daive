import { CLOCK_DUE_EVENT, DEFAULT_LATE, type Rule } from "@daive/sdk/contracts"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import { Effect, FileSystem, Layer, SubscriptionRef } from "effect"
import { TestClock } from "effect/testing"
import { CoreEventKinds, ScheduleAlarmsLive } from "../../../src/server/app/index.ts"
import { Alarms, LocalZone } from "../../../src/server/clock/index.ts"
import { Events, EventsLive } from "../../../src/server/events/index.ts"
import { Home, Redactor } from "../../../src/server/platform/index.ts"
import { Rules } from "../../../src/server/triggers/index.ts"

const at = (iso: string): number => Date.parse(iso)

/** A rule of mine that launches `daily` every day at 09:00 (UTC here), paused until `notBefore`. */
const pausedRule = (since: number, notBefore: number | null): Rule => ({
  id: "daily",
  name: "Daily review",
  enabled: true,
  on: [],
  where: {},
  subject: { kind: "clocky", name: "daily" },
  inputs: {},
  workspace: "api",
  schedule: {
    when: { _tag: "Days", days: ["mon", "tue", "wed", "thu", "fri", "sat", "sun"], at: ["09:00"] },
    late: DEFAULT_LATE,
    notBefore,
  },
  owner: "core",
  since,
  createdAt: since,
  updatedAt: since,
  allowed: null,
})

/** The clock of `directory` in UTC, the rules' alarms wired on it, the rules being `held`. */
const appAt = (directory: string, held: SubscriptionRef.SubscriptionRef<ReadonlyArray<Rule>>) =>
  ScheduleAlarmsLive.pipe(
    Layer.provideMerge(
      Layer.succeed(Rules, {
        list: SubscriptionRef.get(held),
        changes: SubscriptionRef.changes(held),
      } as unknown as Rules["Service"]),
    ),
    Layer.provideMerge(Alarms.layer),
    Layer.provideMerge(Layer.succeed(LocalZone, LocalZone.of({ now: Effect.succeed("UTC") }))),
    Layer.provideMerge(CoreEventKinds.pipe(Layer.provideMerge(EventsLive))),
    Layer.provideMerge(Layer.merge(Home.layerAt(directory), Redactor.layer)),
  )

const dues = Effect.flatMap(Events, (events) =>
  events.view({ names: [CLOCK_DUE_EVENT] }).pipe(Effect.map((view) => view.events)),
)

describe("a rule paused until a moment", () => {
  it.effect("does not ring before it, then rings on time, its pause over by itself", () =>
    Effect.gen(function* () {
      const directory = yield* (yield* FileSystem.FileSystem).makeTempDirectoryScoped({
        prefix: "daive-pause-",
      })
      // Saved long ago, paused this morning until tomorrow at midnight.
      yield* TestClock.setTime(at("2026-06-10T08:00:00Z"))
      const since = at("2026-06-01T12:00:00Z")
      const held = yield* SubscriptionRef.make<ReadonlyArray<Rule>>([
        pausedRule(since, at("2026-06-11T00:00:00Z")),
      ])
      yield* Effect.gen(function* () {
        const alarms = yield* Alarms
        yield* alarms.start
        yield* alarms.look
        // Today at 09:00, paused: nothing.
        yield* TestClock.setTime(at("2026-06-10T09:00:10Z"))
        yield* alarms.look
        assert.deepStrictEqual(yield* dues, [])
        // Daive is off all evening and night: tomorrow at 09:00 it rings on time, and only it.
        yield* TestClock.setTime(at("2026-06-11T09:00:10Z"))
        yield* alarms.look
        const [due, ...more] = yield* dues
        assert.deepStrictEqual(more, [])
        assert.deepStrictEqual(
          [due?.data.dueAt, due?.data.why, due?.data.missed],
          [at("2026-06-11T09:00:00Z"), "onTime", 0],
        )
      }).pipe(Effect.scoped, Effect.provide(appAt(directory, held)))
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )

  it.effect("rings late once when Daive was off as its pause ended", () =>
    Effect.gen(function* () {
      const directory = yield* (yield* FileSystem.FileSystem).makeTempDirectoryScoped({
        prefix: "daive-pause-",
      })
      // Paused until the 11th at midnight; Daive starts again on the 12th at 09:40.
      yield* TestClock.setTime(at("2026-06-12T09:40:00Z"))
      const held = yield* SubscriptionRef.make<ReadonlyArray<Rule>>([
        pausedRule(at("2026-06-01T12:00:00Z"), at("2026-06-11T00:00:00Z")),
      ])
      yield* Effect.gen(function* () {
        const alarms = yield* Alarms
        yield* alarms.start
        yield* alarms.look
        const [due] = yield* dues
        // The 12th's, late, standing for the 11th's only: nothing of the pause is caught up.
        assert.deepStrictEqual(
          [due?.data.dueAt, due?.data.why, due?.data.missed],
          [at("2026-06-12T09:00:00Z"), "off", 1],
        )
      }).pipe(Effect.scoped, Effect.provide(appAt(directory, held)))
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )
})
