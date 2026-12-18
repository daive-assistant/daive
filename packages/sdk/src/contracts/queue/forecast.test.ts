import { assert, describe, it } from "@effect/vitest"
import { type Expected, FORECAST_ROOTS, forecast } from "./forecast.ts"
import type { GateLimits, GateRun, GateState } from "./Queue.ts"

const NOW = 50_000_000
const MINUTE = 60_000

const run = (id: string, more: Partial<GateRun> = {}): GateRun => ({
  id,
  parent: null,
  kind: "agent",
  subject: "agent:review",
  status: "queued",
  createdAt: NOW - MINUTE,
  startedAt: null,
  updatedAt: NOW - MINUTE,
  alone: false,
  claims: { folder: null, target: null, claude: false },
  hold: {
    since: NOW - MINUTE,
    rank: 0,
    notBefore: null,
    approval: false,
    tries: 0,
    note: null,
    changes: [],
  },
  ...more,
})

const rank = (id: string, rankOf: number, more: Partial<GateRun> = {}) => {
  const base = run(id, more)
  return { ...base, hold: base.hold === null ? null : { ...base.hold, rank: rankOf } }
}

const working = (id: string, startedAt: number, more: Partial<GateRun> = {}) =>
  run(id, { status: "running", startedAt, hold: null, ...more })

const world = (runs: ReadonlyArray<GateRun>, limits: Partial<GateLimits> = {}): GateState => ({
  runs,
  kinds: ["agent", "script"],
  limits: {
    atOnce: 1,
    aloneAtOnce: 1,
    paused: false,
    alonePaused: false,
    quotaUntil: null,
    quotaYield: null,
    ...limits,
  },
})

const at = (time: number): Expected => ({ _tag: "At", at: time })

describe("forecast", () => {
  const typical = { "agent:review": 10 * MINUTE }

  it("plays the queue forward, one after the other, on their usual times", () => {
    const state = world([working("w", NOW - 4 * MINUTE), rank("a", 1), rank("b", 2)])
    const foreseen = forecast(state, typical, NOW)
    assert.deepStrictEqual(foreseen.get("a"), at(NOW + 6 * MINUTE))
    assert.deepStrictEqual(foreseen.get("b"), at(NOW + 16 * MINUTE))
  })

  it("lets a run late on its usual time end a tenth of it from now", () => {
    const state = world([working("w", NOW - 30 * MINUTE), rank("a", 1)])
    assert.deepStrictEqual(forecast(state, typical, NOW).get("a"), at(NOW + MINUTE))
  })

  it("reads the kind's typical time when the action has none", () => {
    const state = world([
      working("w", NOW, { subject: "script:new", kind: "script" }),
      rank("a", 1),
    ])
    assert.deepStrictEqual(
      forecast(state, { "script:": 2 * MINUTE }, NOW).get("a"),
      at(NOW + 2 * MINUTE),
    )
  })

  it("cannot tell behind a run with no typical time, nor behind one that waits", () => {
    const unknown = world([working("w", NOW, { subject: "agent:new" }), rank("a", 1)])
    assert.deepStrictEqual(forecast(unknown, typical, NOW).get("a"), { _tag: "Unknown" })
    const waits = world([working("w", NOW, { status: "waiting" }), rank("a", 1)])
    // A run that waits lends its place: the next one starts now.
    assert.deepStrictEqual(forecast(waits, typical, NOW).get("a"), at(NOW))
  })

  it("says Mine for what waits for my yes, and starts the others around it", () => {
    const state = world([
      run("mine", { hold: { ...(run("x").hold as NonNullable<GateRun["hold"]>), approval: true } }),
      rank("a", 1),
    ])
    const foreseen = forecast(state, typical, NOW)
    assert.deepStrictEqual(foreseen.get("mine"), { _tag: "Mine" })
    assert.deepStrictEqual(foreseen.get("a"), at(NOW))
  })

  it("waits for a not-before and for Claude's limit", () => {
    const later = run("later", {
      hold: { ...(run("x").hold as NonNullable<GateRun["hold"]>), notBefore: NOW + 5 * MINUTE },
    })
    assert.deepStrictEqual(
      forecast(world([later]), typical, NOW).get("later"),
      at(NOW + 5 * MINUTE),
    )
    const claude = run("claude", { claims: { folder: null, target: null, claude: true } })
    const quota = world([claude], { quotaUntil: NOW + 30 * MINUTE })
    assert.deepStrictEqual(forecast(quota, typical, NOW).get("claude"), at(NOW + 30 * MINUTE))
    // What starts alone waits for the window it leaves to me to reset.
    const rule = run("rule", { alone: true, claims: { folder: null, target: null, claude: true } })
    const yielding = world([rule], {
      quotaYield: { until: NOW + 20 * MINUTE, window: "session", utilization: 85 },
    })
    assert.deepStrictEqual(forecast(yielding, typical, NOW).get("rule"), at(NOW + 20 * MINUTE))
  })

  it("says nothing of a paused queue", () => {
    const state = world([rank("a", 1)], { paused: true })
    assert.deepStrictEqual(forecast(state, typical, NOW).get("a"), { _tag: "Unknown" })
  })

  it("leaves the queued steps out, and foresees the first roots only", () => {
    const roots = Array.from({ length: FORECAST_ROOTS + 5 }, (_, index) => rank(`r${index}`, index))
    const state = world([working("p", NOW), run("step", { parent: "p" }), ...roots], {
      atOnce: 100,
    })
    const foreseen = forecast(state, typical, NOW)
    assert.isFalse(foreseen.has("step"))
    assert.deepStrictEqual(foreseen.get("r0"), at(NOW))
    assert.deepStrictEqual(foreseen.get(`r${FORECAST_ROOTS - 1}`), at(NOW))
    assert.deepStrictEqual(foreseen.get(`r${FORECAST_ROOTS}`), { _tag: "Unknown" })
  })

  it("keeps a folder taken until the family that took it ends", () => {
    const folder = { folder: "api#fix", target: null, claude: false }
    const state = world([working("w", NOW, { claims: folder }), rank("a", 1, { claims: folder })], {
      atOnce: 4,
    })
    assert.deepStrictEqual(forecast(state, typical, NOW).get("a"), at(NOW + 10 * MINUTE))
  })
})
