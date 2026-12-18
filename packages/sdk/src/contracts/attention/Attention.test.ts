import { assert, describe, it } from "@effect/vitest"
import { copyIssues } from "../../i18n/index.ts"
import { becauseOf } from "./Attention.ts"
import { AttentionMessages } from "./messages.ts"

describe("the attention's catalog", () => {
  it("follows the copy rules", () => {
    assert.deepStrictEqual(copyIssues(AttentionMessages), [])
  })
})

describe("becauseOf", () => {
  it("says the place of a line by the moment it is sorted by", () => {
    assert.deepStrictEqual(becauseOf({ tier: "expiring", since: 1, expiresAt: 9 }), {
      key: "core.attention.because.expiring",
      params: { at: 9 },
    })
    assert.deepStrictEqual(becauseOf({ tier: "review", since: 1, expiresAt: null }), {
      key: "core.attention.because.review",
      params: { at: 1 },
    })
  })
})
