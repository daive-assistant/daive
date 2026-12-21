import { describe, expect, it } from "@effect/vitest"
import { fixTextOf, problemPlaceOf } from "./problems.ts"

const ASK = "Fix these problems on lines you wrote:"
const problem = (line: number, message: string) => ({
  file: "src/webhooks.ts",
  line,
  message,
  source: "ts",
})

describe("what Ask Claude to fix them writes", () => {
  it("names one problem on the same line", () => {
    expect(fixTextOf(ASK, [problem(42, "Argument of type 'number' is not assignable.")])).toBe(
      "Fix these problems on lines you wrote: @src/webhooks.ts#42 Argument of type 'number' is not assignable.",
    )
  })

  it("names several, each on a line of its own", () => {
    expect(fixTextOf(ASK, [problem(42, "One."), problem(43, "Two.")])).toBe(
      `${ASK}\n@src/webhooks.ts#42 One.\n@src/webhooks.ts#43 Two.`,
    )
  })

  it("places a problem by its file and line", () => {
    expect(problemPlaceOf(problem(42, "One."))).toBe("src/webhooks.ts:42")
  })
})
