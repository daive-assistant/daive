import type { SessionSleep } from "@daive/sdk/contracts"
import { describe, expect, it } from "@effect/vitest"
import {
  alarmSinceOf,
  armedSleepOf,
  dueAtOf,
  keptNoteOf,
  OVERSLEPT_MS,
  sleepAfterTurn,
  sleepIdOf,
  sleepRefusalOf,
  wokenSleep,
} from "../../../../src/server/sessions/domain/sleep.ts"

const armed = armedSleepOf({
  id: "s-1",
  until: { name: "forge.mr.merged", entity: null, where: "" },
  about: "team/api!42",
  deadline: 10_000,
  from: { at: 0, id: "" },
})

const asleep: SessionSleep = { ...armed, state: "asleep", since: 100 }

const done = { queued: false, failed: false, stopped: false, background: false }

describe("sleepRefusalOf", () => {
  it("arms when nothing stands in the way", () => {
    expect(sleepRefusalOf({ background: 0, wakesInARow: 23, happened: null })).toBeNull()
  })

  it("refuses with tasks in the background, after 24 turns alone, or once it happened", () => {
    expect(sleepRefusalOf({ background: 2, wakesInARow: 0, happened: null })).toEqual({
      _tag: "Background",
      count: 2,
    })
    expect(sleepRefusalOf({ background: 0, wakesInARow: 24, happened: null })).toEqual({
      _tag: "InARow",
      count: 24,
    })
    expect(
      sleepRefusalOf({ background: 0, wakesInARow: 0, happened: { at: 5, facts: { a: 1 } } }),
    ).toEqual({ _tag: "Happened", at: 5, facts: { a: 1 } })
  })
})

describe("the transitions of a sleep", () => {
  it("is armed by the call, and keeps what it is about only with an event", () => {
    expect(armed.state).toBe("armed")
    expect(armed.since).toBeNull()
    expect(
      armedSleepOf({ id: "s", until: null, about: "x", deadline: 1, from: { at: 0, id: "" } })
        .about,
    ).toBeNull()
  })

  it("falls asleep when its turn ends well, due at once when its wake came while armed", () => {
    expect(sleepAfterTurn(armed, done, 100)).toEqual({ _tag: "Sleep", sleep: asleep })
    const woken = wokenSleep(armed, "s-1", { _tag: "Me" })
    expect(woken?.state).toBe("armed")
    if (woken === null) return
    const after = sleepAfterTurn(woken, done, 100)
    expect(after._tag === "Sleep" && after.sleep.state).toBe("due")
  })

  it("is cancelled by a stop, a failure, my message or tasks in the background, in that order", () => {
    expect(sleepAfterTurn(armed, { ...done, stopped: true, failed: true }, 1)).toEqual({
      _tag: "Cancel",
      why: "stopped",
    })
    expect(sleepAfterTurn(armed, { ...done, failed: true, queued: true }, 1)).toEqual({
      _tag: "Cancel",
      why: "failed",
    })
    expect(sleepAfterTurn(armed, { ...done, queued: true, background: true }, 1)).toEqual({
      _tag: "Cancel",
      why: "wrote",
    })
    expect(sleepAfterTurn(armed, { ...done, background: true }, 1)).toEqual({
      _tag: "Cancel",
      why: "background",
    })
  })

  it("is due by its event or its deadline, the first cause alone", () => {
    const event = { _tag: "Event", id: "e", name: "forge.mr.merged", at: 500, facts: {} } as const
    const due = wokenSleep(asleep, "s-1", event)
    expect(due?.state).toBe("due")
    expect(due?.wake).toEqual(event)
    if (due === null) return
    expect(wokenSleep(due, "s-1", { _tag: "Deadline", lateMs: 0, why: "onTime" })).toBeNull()
    expect(wokenSleep(asleep, "s-other", event)).toBeNull()
    expect(wokenSleep(null, "s-1", event)).toBeNull()
  })

  it("oversleeps a deadline more than a day late, and only I wake it then", () => {
    const late = wokenSleep(asleep, "s-1", {
      _tag: "Deadline",
      lateMs: OVERSLEPT_MS + 1,
      why: "off",
    })
    expect(late?.state).toBe("overslept")
    expect(
      wokenSleep(asleep, "s-1", { _tag: "Deadline", lateMs: OVERSLEPT_MS, why: "asleep" })?.state,
    ).toBe("due")
    if (late === null) return
    expect(
      wokenSleep(late, "s-1", { _tag: "Event", id: "e", name: "x", at: 1, facts: {} }),
    ).toBeNull()
    expect(wokenSleep(late, "s-1", { _tag: "Me" })?.state).toBe("due")
  })
})

describe("what a sleep keeps", () => {
  it("draws an id, keeps a note without brackets, orders the wakes, rings a passed deadline", () => {
    expect(sleepIdOf("1F3A9C2E-0000")).toBe("s-1f3a9c2e")
    expect(keptNoteOf("  fix <it> now ")).toBe("fix it now")
    expect(keptNoteOf("x".repeat(3_000))).toHaveLength(2_000)
    expect(dueAtOf({ ...asleep, wake: { _tag: "Me" } })).toBe(0)
    expect(dueAtOf({ ...asleep, wake: { _tag: "Deadline", lateMs: 5, why: "onTime" } })).toBe(
      10_000,
    )
    expect(alarmSinceOf(asleep)).toBe(100)
    expect(alarmSinceOf({ ...asleep, since: 20_000 })).toBe(9_999)
  })
})
