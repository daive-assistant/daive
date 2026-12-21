import { assert, describe, it } from "@effect/vitest"
import { claimsOf } from "../../../src/server/reviews/domain/claims.ts"

describe("claimsOf", () => {
  it("finds nothing in a message without claims", () => {
    assert.deepStrictEqual([...claimsOf("I took VAT per country.\nDone.")], [])
  })

  it("reads done, not done and question, with their words", () => {
    const claims = claimsOf(
      "I take VAT per country now.\n\n#1: done\n#2: not done — the API is public\n#3: question - which country?",
    )
    assert.deepStrictEqual(Object.fromEntries(claims), {
      1: { said: "done", words: "" },
      2: { said: "notDone", words: "the API is public" },
      3: { said: "question", words: "which country?" },
    })
  })

  it("leaves out what is malformed", () => {
    const claims = claimsOf(
      "#: done\n#x: done\n#1 done\n#2: finished\nsee #3: done later\n#0: done\n#4: Not  Done",
    )
    assert.deepStrictEqual(Object.fromEntries(claims), { 4: { said: "notDone", words: "" } })
  })

  it("reads bold, bullets, numbered items and quoted words", () => {
    const claims = claimsOf(
      '- **#1: done**\n* #2: **not done** – "the API is public"\n3. `#3: question — why?`\n+ __#4__: done',
    )
    assert.deepStrictEqual(Object.fromEntries(claims), {
      1: { said: "done", words: "" },
      2: { said: "notDone", words: "the API is public" },
      3: { said: "question", words: "why?" },
      4: { said: "done", words: "" },
    })
  })

  it("keeps the last line said of a note, and cuts long words", () => {
    const claims = claimsOf(`#1: not done — first\n#1: done\n#2: not done — ${"x".repeat(300)}`)
    assert.deepStrictEqual(claims.get(1), { said: "done", words: "" })
    assert.strictEqual(claims.get(2)?.words.length, 200)
  })
})
