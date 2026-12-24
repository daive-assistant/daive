import { assert, describe, it } from "@effect/vitest"

let tries = 0

describe("a trial of the CI", () => {
  it("passes the second time", () => {
    tries += 1
    assert.strictEqual(tries, 2)
  })
})
