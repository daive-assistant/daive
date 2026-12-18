/**
 * One look at the clock, pure: which alarms ring, for which due time, how late and why, and when
 * to look again. The server's clock (`Alarms`) only waits and writes around it; the scheduled
 * tasks' page replays a week with the same function.
 */
import { duesOf, nextOf } from "./times.ts"
import type { LatePolicy, When } from "./When.ts"

/** At most this long between two looks. */
export const LOOK_EVERY = 30_000
/** A ring later than this after its due time is late. */
export const GRACE = 120_000
/** The clock went back by more than this between two looks: it is read again from now. */
const BACKWARDS = 60_000
const MINUTE = 60_000

/** Why a ring is late, or that it is not. */
export type RingWhy = "onTime" | "off" | "asleep"

export interface Alarm {
  /** "<owner>/<name>": "rule/core/daily-review", "session/<id>/<sleep>", "message/<session>/<message>". */
  readonly id: string
  readonly when: When
  readonly late: LatePolicy
  /** Nothing at or before this rings: a rule's `since`, a sleep's `since`, a message's `at`. */
  readonly since: number
}

export interface Ring {
  readonly alarm: string
  readonly dueAt: number
  readonly lateMs: number
  /** Earlier due times this one stands for. */
  readonly missed: number
  readonly why: RingWhy
  /** `false`: too late for its `LatePolicy`; its owner records it as missed and starts nothing. */
  readonly run: boolean
}

/** `startedAt`: when this server started; `before`: the previous look, `null` on the first. */
export interface Look {
  readonly now: number
  readonly zone: string
  readonly startedAt: number
  readonly before: number | null
}

export interface Looked {
  /** The earliest due first. */
  readonly rings: ReadonlyArray<Ring>
  /** As it will be once the rings are written. */
  readonly last: ReadonlyMap<string, number>
  /** The `Once` alarms that rang: nothing of theirs is left to ring. */
  readonly done: ReadonlyArray<string>
  /** `min(now + LOOK_EVERY, the earliest next)`. */
  readonly nextLook: number
  /** The look came long after the one before: the machine slept (or the loop was blocked). */
  readonly slept: { readonly from: number; readonly to: number } | null
}

/** The owner of an alarm: what its id says before its first `/`. */
export const alarmOwnerOf = (id: string): string => {
  const slash = id.indexOf("/")
  return slash === -1 ? id : id.slice(0, slash)
}

/** Whether a ring `lateMs` late is still run under `late`. */
const runs = (why: RingWhy, lateMs: number, late: LatePolicy): boolean =>
  why === "onTime" ||
  (late.run === "once" && (late.within === null || lateMs <= late.within * MINUTE))

/**
 * One look at the clock. For each alarm: its due times since its last ring (or its `since`) up to
 * now make one ring, for the latest, which stands for the others (`missed`); later than `GRACE`, it
 * is late, because Daive was off (`off`, before this server started) or the machine slept
 * (`asleep`), and runs only if its `LatePolicy` lets it. A clock gone back by more than a minute
 * reads each alarm again from now.
 */
export const look = (
  alarms: ReadonlyArray<Alarm>,
  last: ReadonlyMap<string, number>,
  at: Look,
): Looked => {
  const { now, zone, startedAt, before } = at
  const backwards = before !== null && now < before - BACKWARDS
  const rings: Array<Ring> = []
  const nextLast = new Map(last)
  const done: Array<string> = []
  let nextLook = now + LOOK_EVERY

  for (const alarm of alarms) {
    let from = Math.max(last.get(alarm.id) ?? alarm.since, alarm.since)
    if (backwards && from > now) {
      from = now
      if (last.has(alarm.id)) nextLast.set(alarm.id, now)
    }
    const { latest, count } = duesOf(alarm.when, from, now, zone)
    if (latest !== null) {
      const lateMs = now - latest
      const why: RingWhy = lateMs <= GRACE ? "onTime" : latest < startedAt ? "off" : "asleep"
      rings.push({
        alarm: alarm.id,
        dueAt: latest,
        lateMs,
        missed: Math.max(0, count - 1),
        why,
        run: runs(why, lateMs, alarm.late),
      })
      nextLast.set(alarm.id, latest)
      if (alarm.when._tag === "Once") done.push(alarm.id)
    }
    const next = nextOf(alarm.when, Math.max(from, now), zone)
    if (next !== null && next < nextLook) nextLook = next
  }

  rings.sort((a, b) => a.dueAt - b.dueAt || a.alarm.localeCompare(b.alarm))
  const slept =
    before !== null && now - before > LOOK_EVERY + GRACE ? { from: before, to: now } : null
  return { rings, last: nextLast, done, nextLook, slept }
}
