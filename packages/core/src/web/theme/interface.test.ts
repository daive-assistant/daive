import { assert, describe, it } from "@effect/vitest"
import { echoOf, effectiveTheme, formatTheme, parseTheme } from "./interface.ts"

describe("the local copy of the theme", () => {
  it("reads what Daive wrote, and `system` from anything else", () => {
    assert.strictEqual(parseTheme(formatTheme("dark")), "dark")
    assert.strictEqual(parseTheme(null), "system")
    assert.strictEqual(parseTheme("not json"), "system")
    assert.strictEqual(parseTheme('{"theme":"sepia"}'), "system")
    assert.strictEqual(parseTheme('{"language":"en","theme":"light"}'), "light")
  })
})

describe("the theme shown", () => {
  it("is the chosen one, or the system's", () => {
    assert.strictEqual(effectiveTheme("system", true), "dark")
    assert.strictEqual(effectiveTheme("system", false), "light")
    assert.strictEqual(effectiveTheme("light", true), "light")
  })
})

describe("the server's echo of a theme", () => {
  it("is stale while a later choice of this browser is still awaited", () => {
    assert.deepStrictEqual(echoOf(["light", "dark"], "light"), { stale: true, sent: ["dark"] })
    assert.deepStrictEqual(echoOf(["dark"], "dark"), { stale: false, sent: [] })
  })

  it("is taken when this browser never sent it", () => {
    assert.deepStrictEqual(echoOf(["light"], "dark"), { stale: false, sent: [] })
    assert.deepStrictEqual(echoOf([], "dark"), { stale: false, sent: [] })
  })
})
