import { join } from "node:path"
import { type Alarm, DEFAULT_LATE, type Ring } from "@daive/sdk/contracts"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import { Clock, type Duration, Effect, Fiber, FileSystem, Layer, Queue, type Scope } from "effect"
import { TestClock } from "effect/testing"
import { CoreEventKinds } from "../../../src/server/app/index.ts"
import { Alarms, CLOCK_FILE_NAME, LocalZone } from "../../../src/server/clock/index.ts"
import { Events, EventsLive } from "../../../src/server/events/index.ts"
import { Home, Redactor } from "../../../src/server/platform/index.ts"

const at = (iso: string): number => Date.parse(iso)
const SECOND = 1_000
const MINUTE = 60 * SECOND
const HOUR = 60 * MINUTE

/** The zone the machine says, changed by a test as a person would in the settings. */
interface Zone {
  name: string
}

/** The clock of the home `directory`, in `zone`, with the core's kinds of events declared. */
const alarmsAt = (directory: string, zone: Zone) =>
  Alarms.layer.pipe(
    Layer.provideMerge(
      Layer.succeed(LocalZone, LocalZone.of({ now: Effect.sync(() => zone.name) })),
    ),
    Layer.provideMerge(CoreEventKinds.pipe(Layer.provideMerge(EventsLive))),
    Layer.provideMerge(Layer.merge(Home.layerAt(directory), Redactor.layer)),
  )

/** The test's clock, moved by `offset` (as the sandbox's): what it says, never how it sleeps. */
const shifted = (clock: Clock.Clock, offset: { ms: number }): Clock.Clock => {
  const millis = () => clock.currentTimeMillisUnsafe() + offset.ms
  const nanos = () => clock.currentTimeNanosUnsafe() + BigInt(offset.ms) * 1_000_000n
  return {
    currentTimeMillisUnsafe: millis,
    currentTimeMillis: Effect.sync(millis),
    currentTimeNanosUnsafe: nanos,
    currentTimeNanos: Effect.sync(nanos),
    monotonicTimeNanosUnsafe: () => clock.monotonicTimeNanosUnsafe(),
    monotonicTimeNanos: clock.monotonicTimeNanos,
    sleep: (duration) => clock.sleep(duration),
  }
}

const everyDayAt = (time: string, patch: Partial<Alarm> = {}): Alarm => ({
  id: "rule/core/daily",
  when: { _tag: "Days", days: ["mon", "tue", "wed", "thu", "fri", "sat", "sun"], at: [time] },
  late: DEFAULT_LATE,
  since: 0,
  ...patch,
})

/** A home of its own, for the test. */
const tempHome = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem
  return yield* fs.makeTempDirectoryScoped({ prefix: "daive-clock-" })
})

/** Runs `body` with the clock of `directory` in `zone`, its rings of `rule` kept in a queue. */
const withAlarms = <A, E>(
  directory: string,
  zone: Zone,
  body: (
    rings: Queue.Queue<Ring>,
  ) => Effect.Effect<A, E, Alarms | Events | Scope.Scope | FileSystem.FileSystem>,
) =>
  Effect.gen(function* () {
    const rings = yield* Queue.unbounded<Ring>()
    yield* (yield* Alarms).handle("rule", (ring) => Queue.offer(rings, ring))
    return yield* body(rings)
  }).pipe(Effect.scoped, Effect.provide(alarmsAt(directory, zone)))

const readLast = (directory: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const text = yield* fs.readFileString(join(directory, CLOCK_FILE_NAME))
    return (JSON.parse(text) as { last: Record<string, number> }).last
  })

describe("Alarms", () => {
  it.effect("rings once, on time, and looks at least every 30 s, in the zone of the moment", () =>
    Effect.gen(function* () {
      const directory = yield* tempHome
      yield* TestClock.setTime(at("2026-06-10T06:59:00Z"))
      const zone: Zone = { name: "UTC" }
      yield* withAlarms(directory, zone, (rings) =>
        Effect.gen(function* () {
          const alarms = yield* Alarms
          yield* alarms.set(everyDayAt("09:00", { since: at("2026-06-10T06:59:00Z") }))
          yield* alarms.start
          yield* alarms.look
          // 09:00 in UTC is two hours away; the machine moves to Paris, where 09:00 is 07:00Z.
          zone.name = "Europe/Paris"
          yield* TestClock.adjust("30 seconds")
          assert.strictEqual(yield* Queue.size(rings), 0)
          yield* TestClock.adjust("30 seconds")
          const ring = yield* Queue.take(rings)
          assert.deepStrictEqual(ring, {
            alarm: "rule/core/daily",
            dueAt: at("2026-06-10T07:00:00Z"),
            lateMs: 0,
            missed: 0,
            why: "onTime",
            run: true,
          })
          yield* TestClock.adjust("5 minutes")
          yield* alarms.look
          assert.strictEqual(yield* Queue.size(rings), 0)
          assert.deepStrictEqual(yield* readLast(directory), {
            "rule/core/daily": at("2026-06-10T07:00:00Z"),
          })
        }),
      )
    }).pipe(Effect.provide(NodeServices.layer)),
  )

  it.effect("nothing rings before start", () =>
    Effect.gen(function* () {
      const directory = yield* tempHome
      const T = at("2026-06-10T08:00:00Z")
      yield* TestClock.setTime(T)
      yield* withAlarms(directory, { name: "UTC" }, (rings) =>
        Effect.gen(function* () {
          const alarms = yield* Alarms
          yield* alarms.set({
            id: "rule/core/once",
            when: { _tag: "Once", at: T + 10 * SECOND },
            late: DEFAULT_LATE,
            since: T,
          })
          yield* TestClock.adjust("1 minute")
          yield* alarms.look
          assert.strictEqual(yield* Queue.size(rings), 0)
          yield* alarms.start
          const ring = yield* Queue.take(rings)
          assert.strictEqual(ring.dueAt, T + 10 * SECOND)
          assert.strictEqual(ring.why, "onTime")
        }),
      )
    }).pipe(Effect.provide(NodeServices.layer)),
  )

  it.effect("a slow owner is cut at 5 s, then rung again, once", () =>
    Effect.gen(function* () {
      const directory = yield* tempHome
      const T = at("2026-06-10T08:00:00Z")
      yield* TestClock.setTime(T)
      yield* Effect.gen(function* () {
        const alarms = yield* Alarms
        const rings = yield* Queue.unbounded<Ring>()
        let calls = 0
        yield* alarms.handle("session", (ring) =>
          Effect.suspend(() => {
            calls++
            return calls === 1 ? Effect.never : Queue.offer(rings, ring)
          }),
        )
        yield* alarms.set({
          id: "session/s1/s-1",
          when: { _tag: "Once", at: T + 10 * SECOND },
          late: { run: "once", within: null },
          since: T,
        })
        yield* alarms.start
        yield* TestClock.adjust("10 seconds")
        assert.strictEqual(calls, 1)
        yield* TestClock.adjust("5 seconds")
        assert.strictEqual(yield* Queue.size(rings), 0)
        const kept = yield* Effect.option(readLast(directory))
        assert.isTrue(kept._tag === "None" || Object.keys(kept.value).length === 0)
        yield* TestClock.adjust("30 seconds")
        const ring = yield* Queue.take(rings)
        assert.strictEqual(ring.dueAt, T + 10 * SECOND)
        assert.strictEqual(calls, 2)
        yield* TestClock.adjust("2 minutes")
        yield* alarms.look
        assert.strictEqual(calls, 2)
      }).pipe(Effect.scoped, Effect.provide(alarmsAt(directory, { name: "UTC" })))
    }).pipe(Effect.provide(NodeServices.layer)),
  )

  it.effect(
    "starts again from clock.json: what rang does not ring again, what was missed rings once",
    () =>
      Effect.gen(function* () {
        const directory = yield* tempHome
        const zone: Zone = { name: "UTC" }
        const T = at("2026-06-10T08:59:50Z")
        yield* TestClock.setTime(T)
        yield* withAlarms(directory, zone, (rings) =>
          Effect.gen(function* () {
            const alarms = yield* Alarms
            yield* alarms.set(everyDayAt("09:00", { since: T }))
            yield* alarms.set({
              id: "rule/core/gone",
              when: { _tag: "Once", at: T + 5 * SECOND },
              late: DEFAULT_LATE,
              since: T,
            })
            yield* alarms.start
            yield* TestClock.adjust("10 seconds")
            const rung = [yield* Queue.take(rings), yield* Queue.take(rings)]
            assert.deepStrictEqual(
              rung.map((ring) => ring.alarm),
              ["rule/core/gone", "rule/core/daily"],
            )
            // The look after the rings: once it ends, what they wrote is on disk.
            yield* alarms.look
          }),
        )
        assert.deepStrictEqual(yield* readLast(directory), {
          "rule/core/daily": at("2026-06-10T09:00:00Z"),
          "rule/core/gone": T + 5 * SECOND,
        })

        // Started again at 09:00:30: nothing rings twice.
        yield* TestClock.setTime(at("2026-06-10T09:00:30Z"))
        yield* withAlarms(directory, zone, (rings) =>
          Effect.gen(function* () {
            const alarms = yield* Alarms
            yield* alarms.set(everyDayAt("09:00", { since: T }))
            yield* alarms.start
            yield* alarms.look
            assert.strictEqual(yield* Queue.size(rings), 0)
            // An alarm no owner set again is gone with its `last`.
            assert.deepStrictEqual(yield* readLast(directory), {
              "rule/core/daily": at("2026-06-10T09:00:00Z"),
            })
          }),
        )

        // Off for three days: one ring, for the latest 09:00, late because Daive was off.
        yield* TestClock.setTime(at("2026-06-13T10:00:00Z"))
        yield* withAlarms(directory, zone, (rings) =>
          Effect.gen(function* () {
            const alarms = yield* Alarms
            yield* alarms.set(everyDayAt("09:00", { since: T }))
            yield* alarms.start
            const ring = yield* Queue.take(rings)
            assert.deepStrictEqual(ring, {
              alarm: "rule/core/daily",
              dueAt: at("2026-06-13T09:00:00Z"),
              lateMs: HOUR,
              missed: 2,
              why: "off",
              run: true,
            })
            yield* alarms.look
            assert.strictEqual(yield* Queue.size(rings), 0)
          }),
        )
      }).pipe(Effect.provide(NodeServices.layer)),
  )

  it.effect("records core.clock.slept when a look comes long after the one before", () =>
    Effect.gen(function* () {
      const directory = yield* tempHome
      yield* TestClock.setTime(at("2026-06-10T08:00:00Z"))
      const offset = { ms: 0 }
      const clock = yield* Clock.Clock
      /** The test clock's own, while the shifted one is provided. */
      const adjust = (by: Duration.Input) =>
        TestClock.adjust(by).pipe(Effect.provideService(Clock.Clock, clock))
      yield* withAlarms(directory, { name: "UTC" }, () =>
        Effect.gen(function* () {
          const alarms = yield* Alarms
          yield* alarms.start
          yield* alarms.look
          const from = yield* Clock.currentTimeMillis
          // The machine sleeps ten minutes: no timer of this process ran meanwhile.
          offset.ms += 10 * MINUTE
          yield* alarms.look
          const view = yield* (yield* Events).view({ names: ["core.clock.slept"] })
          assert.strictEqual(view.events.length, 1)
          assert.deepStrictEqual(view.events[0]?.data, { from, to: from + 10 * MINUTE })
          assert.strictEqual(view.events[0]?.at, from + 10 * MINUTE)
          // A look on time records nothing more.
          yield* adjust("30 seconds")
          yield* alarms.look
          assert.strictEqual(
            (yield* (yield* Events).view({ names: ["core.clock.slept"] })).events.length,
            1,
          )
        }),
      ).pipe(Effect.provideService(Clock.Clock, shifted(clock, offset)))
    }).pipe(Effect.provide(NodeServices.layer)),
  )

  it.effect("sleepUntil waits for its time, and returns at once when it is past", () =>
    Effect.gen(function* () {
      const directory = yield* tempHome
      const T = at("2026-06-10T08:00:00Z")
      yield* TestClock.setTime(T)
      yield* withAlarms(directory, { name: "UTC" }, () =>
        Effect.gen(function* () {
          const alarms = yield* Alarms
          yield* alarms.start
          assert.deepStrictEqual(yield* alarms.sleepUntil(T - 2 * SECOND), { lateMs: 2 * SECOND })
          const soon = yield* Effect.forkChild(alarms.sleepUntil(T + 20 * SECOND))
          yield* TestClock.adjust("20 seconds")
          assert.deepStrictEqual(yield* Fiber.join(soon), { lateMs: 0 })
        }),
      )
    }).pipe(Effect.provide(NodeServices.layer)),
  )

  it.effect("sleepUntil wakes at a look when the clock jumped past its time", () =>
    Effect.gen(function* () {
      const directory = yield* tempHome
      const T = at("2026-06-10T08:00:00Z")
      yield* TestClock.setTime(T)
      const offset = { ms: 0 }
      const clock = yield* Clock.Clock
      yield* withAlarms(directory, { name: "UTC" }, () =>
        Effect.gen(function* () {
          const alarms = yield* Alarms
          yield* alarms.start
          // The sandbox moves its clock three hours on, then looks: the sleeper wakes.
          const later = yield* Effect.forkChild(alarms.sleepUntil(T + 2 * HOUR))
          yield* Effect.yieldNow
          offset.ms += 3 * HOUR
          yield* alarms.look
          assert.deepStrictEqual(yield* Fiber.join(later), { lateMs: HOUR })
        }),
      ).pipe(Effect.provideService(Clock.Clock, shifted(clock, offset)))
    }).pipe(Effect.provide(NodeServices.layer)),
  )

  it.effect("a look ends though what sleeps is not due, and sleeps on", () =>
    Effect.gen(function* () {
      const directory = yield* tempHome
      const T = at("2026-06-10T08:00:00Z")
      yield* TestClock.setTime(T)
      yield* withAlarms(directory, { name: "UTC" }, () =>
        Effect.gen(function* () {
          const alarms = yield* Alarms
          yield* alarms.start
          const later = yield* Effect.forkChild(alarms.sleepUntil(T + 2 * MINUTE))
          yield* Effect.yieldNow
          yield* alarms.look
          yield* TestClock.adjust("1 minute")
          yield* alarms.look
          assert.isUndefined(later.pollUnsafe())
          yield* TestClock.adjust("1 minute")
          assert.deepStrictEqual(yield* Fiber.join(later), { lateMs: 0 })
        }),
      )
    }).pipe(Effect.provide(NodeServices.layer)),
  )

  it.effect("cancel forgets an alarm and its last", () =>
    Effect.gen(function* () {
      const directory = yield* tempHome
      const T = at("2026-06-10T08:59:50Z")
      yield* TestClock.setTime(T)
      yield* withAlarms(directory, { name: "UTC" }, (rings) =>
        Effect.gen(function* () {
          const alarms = yield* Alarms
          yield* alarms.set(everyDayAt("09:00", { since: T }))
          yield* alarms.start
          yield* TestClock.adjust("10 seconds")
          yield* Queue.take(rings)
          yield* alarms.look
          yield* alarms.cancel("rule/core/daily")
          assert.deepStrictEqual(yield* readLast(directory), {})
          yield* TestClock.adjust("1 day")
          yield* alarms.look
          assert.strictEqual(yield* Queue.size(rings), 0)
        }),
      )
    }).pipe(Effect.provide(NodeServices.layer)),
  )
})
