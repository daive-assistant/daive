import { type CheckRound, ChecksMessages, type RunChecks } from "@daive/sdk/contracts"
import { describe, expect, it } from "vitest"
import {
  checkStateOf,
  endTextOf,
  freshnessAsked,
  freshnessNoteOf,
  heldChecksWith,
  movedNoteOf,
  NO_HELD_CHECKS,
  openAtFirst,
  repairChangeOf,
  shownOutput,
} from "./checkModel.ts"

const t = ChecksMessages.text
const seconds = (ms: number) => `${ms / 1000} s`

const round = (n: number, codes: ReadonlyArray<readonly [string, number]>): CheckRound => ({
  n,
  at: n,
  state: codes.every(([, code]) => code === 0) ? "passed" : "failed",
  attempts: codes.map(([name, code]) => ({
    name,
    run: name,
    end: { _tag: "Exited", code },
    durationMs: 1,
    stdout: "",
    stderr: "",
    second: null,
  })),
  before: null,
  after: null,
  moved: [],
  partial: false,
})

const checks = (...rounds: ReadonlyArray<CheckRound>): RunChecks => ({ rounds, repair: null })

const checked = (state: "checking" | "failed" | "passed" | "skipped", more = {}) => ({
  state,
  why: null,
  current: null,
  repairAsked: false,
  ...more,
})

describe("where the checks stand", () => {
  it("says the command under way and how long it has run, while the run runs", () => {
    const run = {
      status: "running" as const,
      checked: checked("checking", { current: { name: "test", since: 1000 } }),
    }
    expect(checkStateOf(run, null, 42_000, seconds)).toEqual({
      look: "checking",
      tone: "neutral",
      text: t("state.checking", { name: "test", elapsed: "41 s" }),
    })
  })

  it("says stopped once a run that checked no longer runs", () => {
    const run = { status: "cancelled" as const, checked: checked("checking") }
    expect(checkStateOf(run, null, 0, seconds)?.look).toBe("stopped")
  })

  it("says each end of the checks in its tone", () => {
    const of = (state: "failed" | "passed", more = {}) =>
      checkStateOf({ status: "succeeded", checked: checked(state, more) }, null, 0, seconds)
    expect(of("passed")).toEqual({ look: "passed", tone: "success", text: t("state.passed") })
    expect(of("failed")?.tone).toBe("danger")
    expect(of("failed", { repairAsked: true })?.text).toEqual(t("state.failedAfterRepair"))
    const skipped = checkStateOf(
      { status: "succeeded", checked: checked("skipped", { why: t("why.byMe") }) },
      null,
      0,
      seconds,
    )
    expect(skipped?.text).toEqual(t("state.skipped", { why: t("why.byMe") }))
    expect(checkStateOf({ status: "succeeded", checked: null }, null, 0, seconds)).toBeNull()
  })
})

describe("what the card shows of a command", () => {
  it("says how it ended", () => {
    const minutes = (n: number) => String(n)
    expect(endTextOf({ _tag: "Exited", code: 1 }, minutes)).toEqual(t("end.exit", { code: 1 }))
    expect(endTextOf({ _tag: "Exited", code: 127 }, minutes)).toEqual(t("end.notFound"))
    expect(endTextOf({ _tag: "TimedOut", seconds: 600 }, minutes)).toEqual(
      t("end.timedOut", { minutes: "10" }),
    )
    expect(endTextOf({ _tag: "NotStarted", reason: "no shell" }, minutes)).toEqual(
      t("end.notStarted", { reason: "no shell" }),
    )
  })

  it("unfolds the first command that failed in the last round, nothing when all passed", () => {
    expect(openAtFirst(null)).toBeNull()
    expect(
      openAtFirst(
        checks(
          round(1, [["test", 1]]),
          round(2, [
            ["types", 0],
            ["test", 1],
            ["lint", 2],
          ]),
        ),
      ),
    ).toBe("2:test")
    expect(openAtFirst(checks(round(1, [["test", 1]]), round(2, [["test", 0]])))).toBeNull()
  })

  it("drops what would hide or reorder what it printed, keeps lines and tabs", () => {
    expect(shownOutput("ok\u0007\n\tfine\u202Eevil\u2066\u0000")).toBe("ok\n\tfineevil")
  })

  it("holds what was kept, and what prints until a round is kept", () => {
    const live = heldChecksWith(NO_HELD_CHECKS, {
      _tag: "Live",
      name: "test",
      stdout: "1",
      stderr: "",
    })
    expect(live.live?.stdout).toBe("1")
    const kept = heldChecksWith(live, { _tag: "Kept", checks: checks(round(1, [["test", 0]])) })
    expect([kept.live, kept.kept?.rounds.length]).toEqual([null, 1])
  })

  it("says what the repair changed: nothing, the code, or a test first, as a warning", () => {
    expect(repairChangeOf(null)).toBeNull()
    expect(repairChangeOf({ files: [], more: 0 })).toEqual({
      tone: "neutral",
      text: t("repair.changedNothing"),
    })
    expect(repairChangeOf({ files: ["total.mjs"], more: 0 })).toEqual({
      tone: "neutral",
      text: t("repair.changed", { files: { literal: "total.mjs" } }),
    })
    expect(repairChangeOf({ files: ["total.test.mjs"], more: 0 })).toEqual({
      tone: "warning",
      text: t("repair.changedTest", { files: "total.test.mjs" }),
    })
    expect(repairChangeOf({ files: ["total.test.mjs", "total.mjs"], more: 2 })).toEqual({
      tone: "warning",
      text: t("andAlso", {
        first: t("repair.changedTest", { files: "total.test.mjs" }),
        also: t("repair.changedAlso", {
          files: t("andMore", { files: "total.mjs", more: 2 }),
        }),
      }),
    })
  })

  it("says whether the folder is still what the last round saw, once a round ended", () => {
    expect(freshnessNoteOf({ _tag: "Same" })).toEqual({ tone: "neutral", text: t("fresh.same") })
    expect(freshnessNoteOf({ _tag: "Changed", files: ["a.ts", "b.ts"], more: 1 })).toEqual({
      tone: "warning",
      text: t("fresh.changed", { count: 3, files: t("andMore", { files: "a.ts, b.ts", more: 1 }) }),
    })
    expect(freshnessNoteOf({ _tag: "Unknown", reason: t("fresh.gone") }).text).toEqual(
      t("fresh.gone"),
    )
    const one = checks(round(1, [["test", 0]]))
    expect(freshnessAsked({ checked: checked("passed") }, one)).toBe(true)
    expect(freshnessAsked({ checked: checked("checking") }, one)).toBe(false)
    expect(freshnessAsked({ checked: checked("passed") }, checks())).toBe(false)
    expect(freshnessAsked({ checked: null }, one)).toBe(false)
  })

  it("names the files that moved during a round", () => {
    expect(movedNoteOf({ moved: [] })).toBeNull()
    expect(movedNoteOf({ moved: ["dist/a.js"] })?.tone).toBe("warning")
  })
})
