import { type DaiveEvent, DEFAULT_LATE, type EventScope, type RuleSpec } from "@daive/sdk/contracts"
import { calendarDayOf } from "@daive/sdk/i18n"
import { assert, describe, it } from "@effect/vitest"
import { backtestOf } from "../../../src/server/triggers/domain/backtest.ts"

const HOUR = 3_600_000
const PARIS = "Europe/Paris"
const dayOf = (at: number) => calendarDayOf(at, PARIS)

const spec: Pick<RuleSpec, "on" | "where" | "whereOn" | "schedule" | "gather" | "perDay"> = {
  on: ["forge.pushed"],
  where: {},
}

/** `forge.pushed` on merge request `mr` at `at`, labelled as its source names it. */
const pushed = (at: number, mr = "1", scope?: EventScope): DaiveEvent => {
  return {
    id: `ev-${at.toString(36)}-${mr.padStart(8, "0")}`,
    name: "forge.pushed",
    at,
    source: { owner: "forge", label: `team/api!${mr}` },
    data: {},
    trust: "own",
    entity: { kind: "forge.merge_request", id: mr },
    ...(scope === undefined ? {} : { scope }),
  }
}

const options = (from: number, perRuleDay = 10, cut = false) => ({
  from,
  cut,
  guard: { perRuleDay, depth: 3 },
  dayOf,
  workspaceOf: () => undefined,
})

/** Tuesday 1 December 2026, 00:00 in Paris. */
const TUESDAY = Date.UTC(2026, 11, 1) - HOUR

describe("backtestOf", () => {
  it("would have started zero times on nothing, or on events of another name", () => {
    const none = backtestOf(spec, [], options(TUESDAY))
    assert.deepStrictEqual(
      [none.started, none.capped, none.firstCap, none.moments, none.targets],
      [0, 0, null, [], []],
    )
    const other = backtestOf(
      spec,
      [{ ...pushed(TUESDAY + HOUR), name: "forge.merged" }],
      options(0),
    )
    assert.strictEqual(other.started, 0)
  })

  it("starts a rule that gathers once per burst, and holds it to its own cap", () => {
    const MINUTE = 60_000
    const events = [0, 1, 2, 10, 11].map((m) => pushed(TUESDAY + m * MINUTE, "412"))
    const gather = { quietMs: 2 * MINUTE, atMostMs: 10 * MINUTE }
    const result = backtestOf({ ...spec, gather }, events, options(TUESDAY))
    assert.deepStrictEqual(
      result.moments.map((one) => (one.at - TUESDAY) / MINUTE),
      [11, 2],
    )
    const capped = backtestOf({ ...spec, gather, perDay: 1 }, events, options(TUESDAY))
    assert.deepStrictEqual([capped.started, capped.capped], [1, 1])
    const over = backtestOf({ ...spec, perDay: 5 }, events, options(TUESDAY, 2))
    assert.deepStrictEqual([over.started, over.capped], [5, 0])
  })

  it("holds each day to its cap, says when it was first reached, and names the top targets", () => {
    const events = [
      ...[1, 2, 3, 4].map((h) => pushed(TUESDAY + h * HOUR, "412")),
      pushed(TUESDAY + 5 * HOUR, "398"),
      pushed(TUESDAY + 6 * HOUR, "88"),
      // The next day starts its count again.
      pushed(TUESDAY + 25 * HOUR, "398"),
      pushed(TUESDAY + 26 * HOUR, "77"),
    ]
    const result = backtestOf(spec, events.toReversed(), options(TUESDAY, 3))
    assert.deepStrictEqual([result.started, result.capped], [5, 3])
    assert.strictEqual(result.firstCap, TUESDAY + 4 * HOUR)
    assert.deepStrictEqual(
      result.targets.map((one) => [one.target.label, one.count]),
      [
        ["team/api!412", 3],
        // At the same count, the one it would have started on last first.
        ["team/api!77", 1],
        ["team/api!398", 1],
      ],
    )
    // The newest first, each saying whether the cap held it back.
    assert.deepStrictEqual(
      result.moments.map((one) => [one.target?.id, one.capped]),
      [
        ["77", false],
        ["398", false],
        ["88", true],
        ["398", true],
        ["412", true],
        ["412", false],
        ["412", false],
        ["412", false],
      ],
    )
  })

  it("counts a day of 25 hours as one day, at the change of hour", () => {
    // Sunday 25 October 2026 in Paris lasts 25 hours: its last hour is still Sunday.
    const sunday = Date.UTC(2026, 9, 24, 22)
    const events = [pushed(sunday + HOUR), pushed(sunday + 24.5 * HOUR)]
    assert.strictEqual(dayOf(sunday + 24.5 * HOUR), "2026-10-25")
    const result = backtestOf(spec, events, options(sunday, 1))
    assert.deepStrictEqual([result.started, result.capped], [1, 1])
    // The hour after, it is Monday: it starts again.
    const monday = backtestOf(spec, [pushed(sunday + HOUR), pushed(sunday + 25 * HOUR)], {
      ...options(sunday, 1),
    })
    assert.deepStrictEqual([monday.started, monday.capped], [2, 0])
  })

  it("says the window is cut, and reads nothing before where it starts", () => {
    const result = backtestOf(
      spec,
      [pushed(TUESDAY - HOUR), pushed(TUESDAY + HOUR)],
      options(TUESDAY, 10, true),
    )
    assert.deepStrictEqual([result.from, result.cut, result.started], [TUESDAY, true, 1])
  })

  it("passes over what Daive or a dry run made happen, and what a chain too deep led to", () => {
    const result = backtestOf(
      spec,
      [
        pushed(TUESDAY + HOUR, "1", { byDaive: true }),
        pushed(TUESDAY + 2 * HOUR, "2", { shadow: true }),
        pushed(TUESDAY + 3 * HOUR, "3", { depth: 3 }),
        pushed(TUESDAY + 4 * HOUR, "4", { depth: 2 }),
      ],
      options(TUESDAY),
    )
    assert.deepStrictEqual(
      result.moments.map((one) => one.target?.id),
      ["4"],
    )
  })

  it("holds an event to the conditions of the rule, and never replays a rule at a time", () => {
    const where = { ...spec, whereOn: { "forge.pushed": { branch: "main" } } }
    const events = [
      { ...pushed(TUESDAY + HOUR), data: { branch: "main" } },
      { ...pushed(TUESDAY + 2 * HOUR), data: { branch: "dev" } },
    ]
    assert.strictEqual(backtestOf(where, events, options(TUESDAY)).started, 1)
    const scheduled: typeof spec = {
      ...spec,
      schedule: { when: { _tag: "Days", days: ["mon"], at: ["09:00"] }, late: DEFAULT_LATE },
    }
    assert.strictEqual(backtestOf(scheduled, events, options(TUESDAY)).started, 0)
  })
})
