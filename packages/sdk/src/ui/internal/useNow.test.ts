import { afterEach, assert, describe, it } from "@effect/vitest"
import { serverNow, setNowOffset } from "./useNow.ts"

describe("serverNow", () => {
  afterEach(() => setNowOffset(0))

  it("follows the server's clock when it is more than five seconds away, the browser's otherwise", () => {
    setNowOffset(3 * 60 * 60 * 1_000)
    assert.isAtLeast(serverNow() - Date.now(), 3 * 60 * 60 * 1_000 - 50)
    setNowOffset(4_000)
    assert.isBelow(Math.abs(serverNow() - Date.now()), 50)
    setNowOffset(-60_000)
    assert.isAtMost(serverNow() - Date.now(), -60_000 + 50)
  })
})
