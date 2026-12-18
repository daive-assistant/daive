import { assert, describe, it } from "@effect/vitest"
import { copyIssues, formatters } from "../../i18n/index.ts"
import { limitedTextOf, StoreMessages } from "./messages.ts"

const NOW = 1_000_000_000
const f = formatters("en")

describe("the store's catalog", () => {
  it("follows the copy rules", () => {
    assert.deepStrictEqual(copyIssues(StoreMessages), [])
  })

  it("says when a limited source is read next, soon within the minute", () => {
    assert.deepStrictEqual(limitedTextOf(NOW + 125_000, NOW, f), {
      key: "core.store.source.limitedNext",
      params: { in: "in 2 minutes" },
    })
    for (const nextAt of [NOW + 30_000, NOW - 5_000, null]) {
      assert.deepStrictEqual(limitedTextOf(nextAt, NOW, f), {
        key: "core.store.source.limitedSoon",
      })
    }
  })
})
