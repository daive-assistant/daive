import { assert, describe, it } from "@effect/vitest"
import { Option, Schema } from "effect"
import { boundedResultOf, RESULT_SUMMARY_AT_MOST, RunResult } from "./RunResult.ts"

const decode = (value: unknown) => Option.getOrNull(Schema.decodeUnknownOption(RunResult)(value))

describe("RunResult", () => {
  it("holds a web address and a bounded summary only", () => {
    const ok = { verdict: "ok", summary: "Done", url: "https://example.test/pr/1" } as const
    assert.deepStrictEqual(decode(ok), ok)
    assert.isNull(decode({ ...ok, url: "file:///etc/passwd" }))
    assert.isNull(decode({ ...ok, url: "javascript:alert(1)" }))
    assert.isNull(decode({ ...ok, url: `https://example.test/${"x".repeat(2000)}` }))
    assert.isNull(decode({ ...ok, summary: "x".repeat(RESULT_SUMMARY_AT_MOST + 1) }))
  })

  it("keeps the verdict of what a model declared out of bounds, without what is not shown", () => {
    const bounded = boundedResultOf({
      verdict: "blocked",
      summary: "y".repeat(5000),
      url: "vscode://open",
    })
    assert.deepStrictEqual(decode(bounded), {
      verdict: "blocked",
      summary: "y".repeat(RESULT_SUMMARY_AT_MOST),
      url: null,
    })
  })
})
