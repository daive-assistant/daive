import { CLOCK_DUE_EVENT, DEFAULT_LATE, type Rule } from "@daive/sdk/contracts"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import { Effect, FileSystem, Layer, Stream, SubscriptionRef } from "effect"
import { TestClock } from "effect/testing"
import { CoreEventKinds, ScheduleAlarmsLive } from "../../../src/server/app/index.ts"
import { Alarms, LocalZone } from "../../../src/server/clock/index.ts"
import { Events, EventsLive } from "../../../src/server/events/index.ts"
import { Home, Redactor } from "../../../src/server/platform/index.ts"
import { Rules } from "../../../src/server/triggers/index.ts"

const at = (iso: string): number => Date.parse(iso)

/** A rule of mine that launches `daily` every day at 09:00 (UTC here), from `since`. */
const dailyRule = (since: number, patch: Partial<Rule> = {}): Rule => ({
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
  },
  owner: "core",
  since,
  createdAt: since,
  updatedAt: since,
  allowed: null,
  ...patch,
})

/** The rules, as the alarms read them: the list and its changes, nothing else. */
const rulesOf = (held: SubscriptionRef.SubscriptionRef<ReadonlyArray<Rule>>) =>
  Layer.succeed(Rules, {
    list: SubscriptionRef.get(held),
    changes: SubscriptionRef.changes(held),
  } as unknown as Rules["Service"])

/** The clock of `directory` in UTC, the core's kinds declared, the rules' alarms wired on it. */
const appAt = (directory: string, held: SubscriptionRef.SubscriptionRef<ReadonlyArray<Rule>>) =>
  ScheduleAlarmsLive.pipe(
    Layer.provideMerge(rulesOf(held)),
    Layer.provideMerge(Alarms.layer),
    Layer.provideMerge(Layer.succeed(LocalZone, LocalZone.of({ now: Effect.succeed("UTC") }))),
    Layer.provideMerge(CoreEventKinds.pipe(Layer.provideMerge(EventsLive))),
    Layer.provideMerge(Layer.merge(Home.layerAt(directory), Redactor.layer)),
  )

const dues = Effect.flatMap(Events, (events) =>
  events.view({ names: [CLOCK_DUE_EVENT] }).pipe(Effect.map((view) => view.events)),
)

describe("the alarms of the rules that start at a time", () => {
  it.effect("a daily rule missed while Daive was off rings once, saying why, then on time", () =>
    Effect.gen(function* () {
      const directory = yield* (yield* FileSystem.FileSystem).makeTempDirectoryScoped({
        prefix: "daive-schedule-",
      })
      // Saved two days ago; Daive starts at 09:40: 09:00 of yesterday and of today were missed.
      yield* TestClock.setTime(at("2026-06-10T09:40:00Z"))
      const held = yield* SubscriptionRef.make<ReadonlyArray<Rule>>([
        dailyRule(at("2026-06-08T12:00:00Z")),
        dailyRule(at("2026-06-08T12:00:00Z"), { id: "off", enabled: false }),
      ])
      yield* Effect.gen(function* () {
        const alarms = yield* Alarms
        yield* alarms.start
        yield* alarms.look
        const [due] = yield* dues
        assert.deepStrictEqual(due?.data, {
          rule: "core/daily",
          dueAt: at("2026-06-10T09:00:00Z"),
          lateMinutes: 40,
          missed: 1,
          why: "off",
          run: true,
        })
        assert.strictEqual(due?.source.owner, "core")
        // Looked again: nothing more.
        yield* TestClock.adjust("1 minute")
        yield* alarms.look
        assert.strictEqual((yield* dues).length, 1)
        // The next morning, on time.
        yield* TestClock.setTime(at("2026-06-11T09:00:10Z"))
        yield* alarms.look
        const next = yield* dues
        assert.strictEqual(next.length, 2)
        assert.deepStrictEqual(
          [next[0]?.data.dueAt, next[0]?.data.why],
          [at("2026-06-11T09:00:00Z"), "onTime"],
        )
        // Turned off: its alarm goes, nothing rings any more.
        yield* SubscriptionRef.set(held, [
          dailyRule(at("2026-06-08T12:00:00Z"), { enabled: false }),
        ])
        yield* Stream.runHead(SubscriptionRef.changes(held))
        yield* Effect.yieldNow
        yield* TestClock.setTime(at("2026-06-12T09:00:10Z"))
        yield* alarms.look
        assert.strictEqual((yield* dues).length, 2)
      }).pipe(Effect.scoped, Effect.provide(appAt(directory, held)))
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )
})
