import { assert, describe, it } from "@effect/vitest"
import { remotePlanOf } from "../../src/server/faultPlan.ts"

describe("what a fake remote does under a fault", () => {
  it("answers from its world without one, or with a latency alone", () => {
    assert.deepStrictEqual(remotePlanOf(undefined), { delayMs: 0, answer: "pass" })
    assert.deepStrictEqual(
      remotePlanOf({ _tag: "Remote", plugin: "acme", latencyMs: 1200, error: null }),
      { delayMs: 1200, answer: "pass" },
    )
  })

  it("answers the status, with retry-after when given, or drops the connection", () => {
    assert.deepStrictEqual(
      remotePlanOf({
        _tag: "Remote",
        plugin: "acme",
        latencyMs: 0,
        error: { _tag: "Status", status: 429, retryAfterSeconds: 30 },
      }),
      {
        delayMs: 0,
        answer: {
          status: 429,
          headers: { "retry-after": "30" },
          body: { message: "429 Too Many Requests" },
        },
      },
    )
    assert.deepStrictEqual(
      remotePlanOf({
        _tag: "Remote",
        plugin: "tracker",
        latencyMs: 50,
        error: { _tag: "Status", status: 401, retryAfterSeconds: null },
      }).answer,
      { status: 401, headers: {}, body: { message: "401 Unauthorized" } },
    )
    assert.deepStrictEqual(
      remotePlanOf({
        _tag: "Remote",
        plugin: "tracker",
        latencyMs: 0,
        error: { _tag: "Unreachable" },
      }),
      { delayMs: 0, answer: "drop" },
    )
  })
})
