import type { Firing, RunSummary, When } from "@daive/sdk/contracts"
import { describe, expect, it } from "@effect/vitest"
import { AGENDA_DAY_AT_MOST, type AgendaInput, type AgendaSchedule, agendaOf } from "./agenda.ts"

const MINUTE = 60_000
const HOUR = 60 * MINUTE

/** Thursday 17 December 2026, 14:32 in UTC. */
const NOW = Date.parse("2026-12-17T14:32:00Z")
const MIDNIGHT = Date.parse("2026-12-17T00:00:00Z")

const daily = (at: `${number}${number}:${number}${number}`): When => ({
  _tag: "Days",
  days: ["mon", "tue", "wed", "thu", "fri", "sat", "sun"],
  at: [at],
})

const schedule = (name: string, when: When, from: number | null = 0): AgendaSchedule => ({
  name,
  label: name,
  when,
  from,
})

const input = (change: Partial<AgendaInput> = {}): AgendaInput => ({
  schedules: [],
  firings: [],
  runs: [],
  now: NOW,
  zone: "UTC",
  days: 7,
  ...change,
})

const firing = (rule: string, at: number, change: Partial<Firing> = {}): Firing =>
  ({
    id: `schedules/${rule}@${at}`,
    owner: "schedules",
    rule,
    ruleName: rule,
    event: { id: String(at), name: "core.clock.due", at },
    target: null,
    root: null,
    depth: 1,
    subject: { kind: "session", name: "new" },
    mode: "ask",
    status: "launched",
    run: `run-${rule}-${at}`,
    note: null,
    due: { at, lateMinutes: 0, missed: 0, why: "onTime" },
    at,
    settledAt: at,
    ...change,
  }) as Firing

const run = (id: string, status: RunSummary["status"]): RunSummary =>
  ({ id, status, startedAt: 0, endedAt: 1 }) as unknown as RunSummary

describe("the agenda", () => {
  it("shows seven empty days from this midnight with no schedule", () => {
    const days = agendaOf(input())
    expect(days).toHaveLength(7)
    expect(days[0]).toMatchObject({ start: MIDNIGHT, today: true, rows: [], more: 0 })
    expect(days.map((day) => day.start - MIDNIGHT)).toEqual(
      [0, 1, 2, 3, 4, 5, 6].map((n) => n * 24 * HOUR),
    )
  })

  it("puts what happened today above what is to come, each with its run", () => {
    const morning = Date.parse("2026-12-17T08:00:00Z")
    const days = agendaOf(
      input({
        schedules: [schedule("merged", daily("08:00")), schedule("notes", daily("18:00"))],
        firings: [firing("merged", morning)],
        runs: [run(`run-merged-${morning}`, "succeeded")],
      }),
    )
    const today = days[0]?.rows ?? []
    expect(today.map((row) => [row._tag, row.name])).toEqual([
      ["Ran", "merged"],
      ["Next", "notes"],
    ])
    expect(today[0]?._tag === "Ran" ? today[0].run?.status : null).toBe("succeeded")
    expect(days[1]?.rows.map((row) => [row._tag, row.name, row.at])).toEqual([
      ["Next", "merged", Date.parse("2026-12-18T08:00:00Z")],
      ["Next", "notes", Date.parse("2026-12-18T18:00:00Z")],
    ])
  })

  it("holds a frequent schedule on one line a day, its 1,440 firings counted with their failures", () => {
    const every: When = { _tag: "Every", minutes: 1 }
    const firings = Array.from({ length: 872 }, (_, i) => firing("tick", MIDNIGHT + i * MINUTE))
    const runs = firings.map((one, i) => run(one.run ?? "", i % 100 === 0 ? "failed" : "succeeded"))
    const days = agendaOf(input({ schedules: [schedule("tick", every)], firings, runs }))
    const today = days[0]?.rows ?? []
    expect(today).toHaveLength(2)
    expect(today[0]).toMatchObject({ _tag: "RanMany", count: 872, failed: 9, at: MIDNIGHT })
    expect(today[1]).toMatchObject({ _tag: "NextMany", at: NOW + MINUTE, count: 1440 - 873 })
    expect(days[1]?.rows).toEqual([
      expect.objectContaining({ _tag: "NextMany", count: 1440, at: MIDNIGHT + 24 * HOUR }),
    ])
  })

  it("shows 20 lines a day and counts the others, with 200 schedules", () => {
    const schedules = Array.from({ length: 200 }, (_, i) =>
      schedule(`s${String(i).padStart(3, "0")}`, daily("09:00")),
    )
    const days = agendaOf(input({ schedules }))
    expect(days[1]?.rows).toHaveLength(AGENDA_DAY_AT_MOST)
    expect(days[1]?.more).toBe(180)
    expect(days[1]?.rows[0]?.name).toBe("s000")
    // Today's 09:00 is past: nothing to come.
    expect(days[0]?.rows).toEqual([])
  })

  it("counts what was skipped and what was missed, never a line each", () => {
    const at = (h: number) => MIDNIGHT + h * HOUR
    const note = { literal: "its last run had not ended" }
    const days = agendaOf(
      input({
        schedules: [schedule("check", daily("09:00"))],
        firings: [
          firing("check", at(9), { status: "skipped", run: null, note }),
          firing("check", at(10), { status: "skipped", run: null, note }),
          firing("check", at(12), {
            due: { at: at(12), lateMinutes: 50, missed: 3, why: "off" },
            at: at(12) + 50 * MINUTE,
          }),
        ],
      }),
    )
    const tags = days[0]?.rows.map((row) => row._tag)
    expect(tags).toEqual(["Skipped", "Ran", "Missed"])
    expect(days[0]?.rows[0]).toMatchObject({ count: 2, note })
    expect(days[0]?.rows[2]).toMatchObject({ count: 3, until: at(12) + 50 * MINUTE })
  })

  it("rings nothing before a pause ends, and nothing at all paused until I resume", () => {
    const monday = Date.parse("2026-12-21T00:00:00Z")
    const days = agendaOf(
      input({
        schedules: [
          schedule("paused", daily("09:00"), monday),
          schedule("held", daily("09:00"), null),
        ],
      }),
    )
    const named = days.flatMap((day) => day.rows.map((row) => [row.name, row.at]))
    expect(named).toEqual([
      ["paused", Date.parse("2026-12-21T09:00:00Z")],
      ["paused", Date.parse("2026-12-22T09:00:00Z")],
      ["paused", Date.parse("2026-12-23T09:00:00Z")],
    ])
  })

  it("follows the days of the zone across a change of hour", () => {
    // Paris moves to summer time on Sunday 29 March 2026: that day has 23 hours.
    const now = Date.parse("2026-03-28T11:00:00Z")
    const days = agendaOf(
      input({
        now,
        zone: "Europe/Paris",
        days: 3,
        schedules: [
          schedule("nine", daily("09:00")),
          schedule("hourly", { _tag: "Every", minutes: 60 }),
        ],
      }),
    )
    expect(days.map((day) => day.start)).toEqual([
      Date.parse("2026-03-27T23:00:00Z"),
      Date.parse("2026-03-28T23:00:00Z"),
      Date.parse("2026-03-29T22:00:00Z"),
    ])
    const sunday = days[1]?.rows ?? []
    expect(sunday.find((row) => row.name === "nine")?.at).toBe(Date.parse("2026-03-29T07:00:00Z"))
    expect(sunday.find((row) => row.name === "hourly")).toMatchObject({
      _tag: "NextMany",
      count: 23,
    })
    expect(days[2]?.rows.find((row) => row.name === "hourly")).toMatchObject({ count: 24 })
  })

  it("puts midnight at the start of its day, and a minute before it at the end of the one before", () => {
    const late = Date.parse("2026-12-17T23:30:00Z")
    const days = agendaOf(
      input({
        now: late,
        schedules: [schedule("midnight", daily("00:00")), schedule("last", daily("23:59"))],
      }),
    )
    expect(days[0]?.rows.map((row) => [row.name, row.at])).toEqual([
      ["last", Date.parse("2026-12-17T23:59:00Z")],
    ])
    expect(days[1]?.rows.map((row) => [row.name, row.at])).toEqual([
      ["midnight", Date.parse("2026-12-18T00:00:00Z")],
      ["last", Date.parse("2026-12-18T23:59:00Z")],
    ])
    // Rung just after midnight for yesterday's 23:59: it stands when it ran.
    const rung = Date.parse("2026-12-17T00:10:00Z")
    const after = agendaOf(
      input({
        schedules: [schedule("last", daily("23:59"))],
        firings: [
          firing("last", Date.parse("2026-12-16T23:59:00Z"), {
            at: rung,
            due: {
              at: Date.parse("2026-12-16T23:59:00Z"),
              lateMinutes: 11,
              missed: 0,
              why: "asleep",
            },
          }),
        ],
      }),
    )
    expect(after[0]?.rows[0]).toMatchObject({ _tag: "Ran", at: rung })
  })
})

describe("the agenda and when Daive ran", () => {
  const DAY = 24 * HOUR
  /** Two weeks of days from 07:45 to 18:30; today from 08:41. */
  const presence = [
    ...Array.from({ length: 14 }, (_, index) => ({
      from: MIDNIGHT - (14 - index) * DAY + 7.75 * HOUR,
      to: MIDNIGHT - (14 - index) * DAY + 18.5 * HOUR,
      after: index === 0 ? null : ("asleep" as const),
    })),
    { from: MIDNIGHT + 8 * HOUR + 41 * MINUTE, to: NOW - MINUTE, after: "off" as const },
  ]

  it("bands today's hours when Daive was not running, from the first span known", () => {
    const [today, tomorrow] = agendaOf(input({ presence }))
    expect(today?.bands).toEqual([{ from: MIDNIGHT, to: MIDNIGHT + 8 * HOUR + 41 * MINUTE }])
    expect(tomorrow?.bands).toEqual([])
    expect(agendaOf(input())[0]?.bands).toEqual([])
  })

  it("tells a time to come when Daive is usually off, and only then", () => {
    const days = agendaOf(
      input({
        presence,
        schedules: [schedule("tidy", daily("07:00")), schedule("review", daily("09:00"))],
      }),
    )
    const tomorrow = days[1]?.rows ?? []
    expect(tomorrow.find((row) => row.name === "tidy")).toMatchObject({
      _tag: "Next",
      usuallyOff: { on: 0, of: 10, time: "07:00", weekend: false },
    })
    expect(tomorrow.find((row) => row.name === "review")).not.toHaveProperty("usuallyOff")
  })
})
