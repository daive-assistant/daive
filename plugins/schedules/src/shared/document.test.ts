import type { TimeOfDay } from "@daive/sdk/contracts"
import { describe, expect, it } from "@effect/vitest"
import type { ActionInfo } from "./actions.ts"
import {
  DOCUMENT_VERSION,
  nameFor,
  type ScheduleDocument,
  scheduleIssues,
  textOf,
} from "./document.ts"

const NOW = Date.parse("2026-12-17T14:32:00Z")
const ZONE = "UTC"

const EVERY_DAY = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const

/** A schedule of `action` at `when`, every other field as the editor writes it. */
const schedule = (
  action: string,
  when: ScheduleDocument["when"],
  label = "Merged yesterday",
): ScheduleDocument => ({
  version: DOCUMENT_VERSION,
  label,
  when,
  action,
  inputs: {},
})

/** `n` different times of a day, 14 minutes apart from midnight. */
const timesOf = (n: number): [TimeOfDay, ...Array<TimeOfDay>] => {
  const times = Array.from({ length: n }, (_, i) => {
    const minutes = i * 14
    return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`
  })
  return times as [TimeOfDay, ...Array<TimeOfDay>]
}

const codesOf = (document: ScheduleDocument, action: ActionInfo | null) =>
  scheduleIssues(document, action, ZONE, NOW).map((issue) => `${issue.code}@${issue.at ?? ""}`)

const OPENS_CLAUDE = { opensSession: true }
const OPENS_NOTHING = { opensSession: false }

describe("scheduleIssues", () => {
  it("refuses a workspace its action does not work in", () => {
    const daily = schedule("agent:review", { _tag: "Days", days: [...EVERY_DAY], at: ["09:00"] })
    const only = {
      opensSession: true,
      workspaces: [{ repo: "git.example.com/team/web", name: "web" }],
    }
    const inside = (repo: string) => codesOf({ ...daily, workspace: { repo, name: "mine" } }, only)
    expect(inside("git.example.com/team/web")).toEqual([])
    expect(inside("git.example.com/team/api")).toEqual(["schedules.issue.elsewhere@workspace"])
  })

  it("refuses a one-time run: it is a launch", () => {
    expect(
      codesOf(schedule("agent:review", { _tag: "Once", at: NOW + 3_600_000 }), OPENS_CLAUDE),
    ).toEqual(["schedules.issue.once@when"])
  })

  it("refuses a new session more than 4 times a day, and takes it 4 times", () => {
    const five = schedule("session:new", { _tag: "Days", days: [...EVERY_DAY], at: timesOf(5) })
    const four = schedule("session:new", { _tag: "Days", days: [...EVERY_DAY], at: timesOf(4) })
    expect(codesOf(five, OPENS_CLAUDE)).toEqual(["schedules.issue.tooOftenSession@when"])
    expect(codesOf(four, OPENS_CLAUDE)).toEqual([])
  })

  it("refuses an agent 97 times a day, and takes it every 15 minutes", () => {
    const often = schedule("agent:review", { _tag: "Days", days: [...EVERY_DAY], at: timesOf(97) })
    expect(codesOf(often, OPENS_CLAUDE)).toEqual(["schedules.issue.tooOftenClaude@when"])
    expect(codesOf(schedule("agent:review", { _tag: "Every", minutes: 15 }), OPENS_CLAUDE)).toEqual(
      [],
    )
  })

  it("takes a script every minute: scripts have no bound", () => {
    expect(codesOf(schedule("script:tidy", { _tag: "Every", minutes: 1 }), OPENS_NOTHING)).toEqual(
      [],
    )
  })

  it("bounds nothing for an action it does not know", () => {
    expect(codesOf(schedule("agent:gone", { _tag: "Every", minutes: 1 }), null)).toEqual([])
  })

  it("says what is wrong by field: the label, the moment, the action", () => {
    const wrong = schedule(
      "review",
      { _tag: "Every", minutes: 30, between: ["19:00", "08:00"] },
      "  ",
    )
    expect(codesOf(wrong, OPENS_CLAUDE)).toEqual([
      "schedules.issue.label@label",
      "core.clock.issue.between@when",
      "schedules.issue.action@action",
    ])
  })
})

describe("a schedule's file", () => {
  it("is named after its label, then -2, -3 when taken, and schedule when nothing is left", () => {
    expect(nameFor("Weekly digest", new Set())).toBe("weekly-digest")
    expect(nameFor("Weekly digest", new Set(["weekly-digest"]))).toBe("weekly-digest-2")
    expect(nameFor("Weekly digest", new Set(["weekly-digest", "weekly-digest-2"]))).toBe(
      "weekly-digest-3",
    )
    expect(nameFor("!!!", new Set())).toBe("schedule")
    expect(nameFor("a".repeat(80), new Set(["a".repeat(64)]))).toBe(`${"a".repeat(62)}-2`)
  })

  it("is written with its keys in a stable order, two spaces and a final new line", () => {
    const text = textOf({
      late: { within: 60, run: "once" },
      workspace: { name: "api", repo: "gitlab.example.com/team/api" },
      inputs: { since: "7 days" },
      action: "script:weekly-digest",
      when: { _tag: "Days", days: ["mon"], at: ["09:00"] },
      label: "Weekly digest",
      version: DOCUMENT_VERSION,
    })
    expect(text).toBe(
      `${JSON.stringify(
        {
          version: 1,
          label: "Weekly digest",
          when: { _tag: "Days", days: ["mon"], at: ["09:00"] },
          action: "script:weekly-digest",
          inputs: { since: "7 days" },
          workspace: { repo: "gitlab.example.com/team/api", name: "api" },
          late: { run: "once", within: 60 },
        },
        null,
        2,
      )}\n`,
    )
  })
})
