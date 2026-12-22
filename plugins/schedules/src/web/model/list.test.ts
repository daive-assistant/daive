import type { RunSummary } from "@daive/sdk/contracts"
import { describe, expect, it } from "@effect/vitest"
import type { ScheduleEntry } from "../../shared/rpcs.ts"
import { labelOf, matchesQuery } from "./label.ts"
import { lastRunsOf } from "./lastRun.ts"

const entry = {
  name: "weekly-digest",
  document: { label: "Weekly digest" },
} as unknown as ScheduleEntry

const run = (id: string, launchedBy: unknown) => ({ id, launchedBy }) as unknown as RunSummary

describe("the list of schedules", () => {
  it("names a schedule by its label, else by its file", () => {
    expect(labelOf(entry)).toBe("Weekly digest")
    expect(labelOf({ ...entry, document: null })).toBe("weekly-digest")
  })

  it("searches the label, the file, the action and the folder", () => {
    expect(matchesQuery(entry, "", [])).toBe(true)
    expect(matchesQuery(entry, "DIGEST", [])).toBe(true)
    expect(matchesQuery(entry, "billing", ["Fix the total", "billing"])).toBe(true)
    expect(matchesQuery(entry, "nightly", ["billing"])).toBe(false)
  })

  it("gives each schedule the last run its own rule started", () => {
    const last = lastRunsOf([
      run("mine", { _tag: "Me" }),
      run("other", { _tag: "Rule", rule: "agents/weekly-digest" }),
      run("new", { _tag: "Rule", rule: "schedules/weekly-digest" }),
      run("old", { _tag: "Rule", rule: "schedules/weekly-digest" }),
    ])
    expect([...last].map(([name, one]) => [name, one.id])).toEqual([["weekly-digest", "new"]])
  })
})
