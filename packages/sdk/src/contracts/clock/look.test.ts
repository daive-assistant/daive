import { assert, describe, it } from "@effect/vitest"
import { type Alarm, alarmOwnerOf, GRACE, LOOK_EVERY, look } from "./look.ts"
import { DEFAULT_LATE } from "./When.ts"

const PARIS = "Europe/Paris"
const NEW_YORK = "America/New_York"
const at = (iso: string): number => Date.parse(iso)
const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

/** Every day at 09:00 (Paris: 07:00 UTC in summer). */
const daily = (patch: Partial<Alarm> = {}): Alarm => ({
  id: "rule/core/daily",
  when: { _tag: "Days", days: ["mon", "tue", "wed", "thu", "fri", "sat", "sun"], at: ["09:00"] },
  late: DEFAULT_LATE,
  since: at("2026-06-01T00:00:00Z"),
  ...patch,
})

const NINE = at("2026-06-10T07:00:00Z")
const STARTED = at("2026-06-01T00:00:00Z")

describe("look", () => {
  it("rings on time, once, and not again at the next look", () => {
    const first = look([daily()], new Map([["rule/core/daily", NINE - DAY]]), {
      now: NINE + 10_000,
      zone: PARIS,
      startedAt: STARTED,
      before: NINE - 20_000,
    })
    assert.deepStrictEqual(first.rings, [
      {
        alarm: "rule/core/daily",
        dueAt: NINE,
        lateMs: 10_000,
        missed: 0,
        why: "onTime",
        run: true,
      },
    ])
    assert.strictEqual(first.last.get("rule/core/daily"), NINE)
    assert.isNull(first.slept)
    assert.deepStrictEqual(first.done, [])
    const again = look([daily()], first.last, {
      now: NINE + 40_000,
      zone: PARIS,
      startedAt: STARTED,
      before: NINE + 10_000,
    })
    assert.deepStrictEqual(again.rings, [])
    assert.strictEqual(again.nextLook, NINE + 40_000 + LOOK_EVERY)
  })

  it("looks again at the earliest next time when it comes before LOOK_EVERY", () => {
    const looked = look([daily()], new Map([["rule/core/daily", NINE - DAY]]), {
      now: NINE - 10_000,
      zone: PARIS,
      startedAt: STARTED,
      before: NINE - 30_000,
    })
    assert.deepStrictEqual(looked.rings, [])
    assert.strictEqual(looked.nextLook, NINE)
  })

  it("a machine that slept: one late ring, `asleep`, and the sleep seen", () => {
    const now = NINE + 40 * MINUTE
    const looked = look([daily()], new Map([["rule/core/daily", NINE - DAY]]), {
      now,
      zone: PARIS,
      startedAt: STARTED,
      before: NINE - 30 * MINUTE,
    })
    assert.deepStrictEqual(looked.rings, [
      {
        alarm: "rule/core/daily",
        dueAt: NINE,
        lateMs: 40 * MINUTE,
        missed: 0,
        why: "asleep",
        run: true,
      },
    ])
    assert.deepStrictEqual(looked.slept, { from: NINE - 30 * MINUTE, to: now })
  })

  it("just past the grace is late; within it, on time", () => {
    const ring = (lateMs: number) =>
      look([daily()], new Map([["rule/core/daily", NINE - DAY]]), {
        now: NINE + lateMs,
        zone: PARIS,
        startedAt: STARTED,
        before: NINE + lateMs - 10_000,
      }).rings[0]?.why
    assert.strictEqual(ring(GRACE), "onTime")
    assert.strictEqual(ring(GRACE + 1), "asleep")
  })

  it("ten days away make one ring, for the latest, that stands for nine more", () => {
    const now = NINE + 10 * DAY + HOUR
    const looked = look([daily()], new Map([["rule/core/daily", NINE]]), {
      now,
      zone: PARIS,
      startedAt: now - MINUTE,
      before: null,
    })
    assert.deepStrictEqual(looked.rings, [
      {
        alarm: "rule/core/daily",
        dueAt: NINE + 10 * DAY,
        lateMs: HOUR,
        missed: 9,
        why: "off",
        run: true,
      },
    ])
    assert.strictEqual(looked.last.get("rule/core/daily"), NINE + 10 * DAY)
    // The first look after a start never says the machine slept.
    assert.isNull(looked.slept)
  })

  it("too late for its policy: it rings, not to run", () => {
    const now = NINE + 14 * HOUR
    const looked = look([daily()], new Map([["rule/core/daily", NINE - DAY]]), {
      now,
      zone: PARIS,
      startedAt: now - MINUTE,
      before: null,
    })
    assert.strictEqual(looked.rings.length, 1)
    assert.strictEqual(looked.rings[0]?.why, "off")
    assert.isFalse(looked.rings[0]?.run)
    const skip = look([daily({ late: { run: "skip", within: null } })], new Map(), {
      now: NINE + 5 * MINUTE,
      zone: PARIS,
      startedAt: STARTED,
      before: NINE,
    })
    assert.isFalse(skip.rings[0]?.run)
    const anyLate = look([daily({ late: { run: "once", within: null } })], new Map(), {
      now: NINE + 3 * DAY,
      zone: PARIS,
      startedAt: STARTED,
      before: NINE,
    })
    assert.isTrue(anyLate.rings[0]?.run)
  })

  it("reactivated after its time: what was due before does not ring", () => {
    const looked = look([daily({ since: NINE + 5 * MINUTE })], new Map(), {
      now: NINE + 6 * MINUTE,
      zone: PARIS,
      startedAt: STARTED,
      before: NINE + 5 * MINUTE,
    })
    assert.deepStrictEqual(looked.rings, [])
  })

  it("a time changed for one already past: it does not ring", () => {
    // 09:00 was set at 10:00 with `since` reset to then (`savedRuleOf`).
    const changed = daily({ since: NINE + HOUR })
    const looked = look([changed], new Map([["rule/core/daily", NINE - DAY]]), {
      now: NINE + HOUR + 10_000,
      zone: PARIS,
      startedAt: STARTED,
      before: NINE + HOUR,
    })
    assert.deepStrictEqual(looked.rings, [])
  })

  it("a session's deadline passed while Daive was off rings at the start, whatever how late", () => {
    const deadline = at("2026-06-10T12:00:00Z")
    const sleep: Alarm = {
      id: "session/s1/s-1",
      when: { _tag: "Once", at: deadline },
      late: { run: "once", within: null },
      since: deadline - HOUR,
    }
    const now = deadline + 30 * HOUR
    const looked = look([sleep], new Map(), {
      now,
      zone: PARIS,
      startedAt: now - 1_000,
      before: null,
    })
    assert.deepStrictEqual(looked.rings, [
      {
        alarm: "session/s1/s-1",
        dueAt: deadline,
        lateMs: 30 * HOUR,
        missed: 0,
        why: "off",
        run: true,
      },
    ])
    assert.deepStrictEqual(looked.done, ["session/s1/s-1"])
    const after = look([sleep], looked.last, {
      now: now + MINUTE,
      zone: PARIS,
      startedAt: now - 1_000,
      before: now,
    })
    assert.deepStrictEqual(after.rings, [])
  })

  it("a clock gone back reads from now, so that a time rung already may ring again", () => {
    const last = new Map([["rule/core/daily", NINE]])
    const back = look([daily()], last, {
      now: NINE - DAY + 10_000,
      zone: PARIS,
      startedAt: STARTED,
      before: NINE + 10_000,
    })
    assert.deepStrictEqual(back.rings, [])
    assert.strictEqual(back.last.get("rule/core/daily"), NINE - DAY + 10_000)
    // Corrected again: 09:00 of the day is read once more (the key of its event stops it).
    const forward = look([daily()], back.last, {
      now: NINE + 20_000,
      zone: PARIS,
      startedAt: STARTED,
      before: NINE - DAY + 40_000,
    })
    assert.strictEqual(forward.rings[0]?.dueAt, NINE)
    // A clock a few seconds back changes nothing.
    const jitter = look([daily()], last, {
      now: NINE + 5_000,
      zone: PARIS,
      startedAt: STARTED,
      before: NINE + 10_000,
    })
    assert.strictEqual(jitter.last.get("rule/core/daily"), NINE)
  })

  it("a change of zone reads the next times in the new one; a Once does not move", () => {
    const last = new Map([["rule/core/daily", NINE]])
    // 09:00 in New York is 13:00 UTC in June.
    const ny = look([daily()], last, {
      now: at("2026-06-10T13:00:30Z"),
      zone: NEW_YORK,
      startedAt: STARTED,
      before: at("2026-06-10T13:00:00Z"),
    })
    assert.strictEqual(ny.rings[0]?.dueAt, at("2026-06-10T13:00:00Z"))
    const once: Alarm = {
      id: "message/s1/m1",
      when: { _tag: "Once", at: at("2026-06-10T15:00:00Z") },
      late: DEFAULT_LATE,
      since: STARTED,
    }
    for (const zone of [PARIS, NEW_YORK]) {
      const looked = look([once], new Map(), {
        now: at("2026-06-10T15:00:10Z"),
        zone,
        startedAt: STARTED,
        before: at("2026-06-10T15:00:00Z"),
      })
      assert.strictEqual(looked.rings[0]?.dueAt, at("2026-06-10T15:00:00Z"))
    }
  })

  it("the earliest due rings first", () => {
    const a = daily({ id: "rule/core/a" })
    const b: Alarm = {
      id: "session/s/x",
      when: { _tag: "Once", at: NINE - 10 * MINUTE },
      late: { run: "once", within: null },
      since: STARTED,
    }
    const looked = look([a, b], new Map([["rule/core/a", NINE - DAY]]), {
      now: NINE + 1_000,
      zone: PARIS,
      startedAt: STARTED,
      before: NINE - 20 * MINUTE,
    })
    assert.deepStrictEqual(
      looked.rings.map((ring) => ring.alarm),
      ["session/s/x", "rule/core/a"],
    )
  })

  it("an alarm's owner is what its id says first", () => {
    assert.strictEqual(alarmOwnerOf("rule/core/daily"), "rule")
    assert.strictEqual(alarmOwnerOf("session/s1/s-1"), "session")
    assert.strictEqual(alarmOwnerOf("alone"), "alone")
  })
})
