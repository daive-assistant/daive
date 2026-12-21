import { describe, expect, it } from "@effect/vitest"
import {
  isBetter,
  measuredValue,
  meets,
  numbersIn,
  parseUntil,
  readNumber,
  type Until,
  untilFromClick,
  untilText,
} from "./until.ts"

const VITEST = [
  " FAIL  src/auth/redirect.test.ts > keeps the query string",
  " \u001b[31mTest Files\u001b[39m  \u001b[1m3 failed\u001b[22m | 41 passed (44)",
  "      Tests  14 failed | 612 passed (626)",
  "   Duration  11.82s",
].join("\n")

const PYTEST = "=========== 3 failed, 41 passed in 1.23s ==========="

const ESLINT = [
  "/src/a.ts",
  "  3:1  error  'x' is unused",
  "",
  "✖ 1 problem (1 error, 0 warnings)",
].join("\n")

const TSC = "src/a.ts(3,1): error TS2304: Cannot find name 'x'.\n\nFound 1 error in src/a.ts:3"

const JEST = [
  "Test Suites: 1 failed, 1 passed, 2 total",
  "Tests:       2 failed, 10 passed, 12 total",
  "Time:        1.2 s",
].join("\n")

const COVERAGE = [
  "Statements   : 85.5% ( 120/140 )",
  "Branches     : 80% ( 40/50 )",
  "Functions    : 90% ( 18/20 )",
  "Lines        : 86.1% ( 118/137 )",
].join("\n")

/** The click on the `text` of the line `line` (its first occurrence). */
const click = (output: string, line: number, text: string): Until => {
  // biome-ignore lint/suspicious/noControlCharactersInRegex: the very characters it removes
  const lines = output.replace(/\u001b\[[0-9;]*m/g, "").split("\n")
  const at = (lines[line] ?? "").indexOf(text)
  return untilFromClick(output, line, at)
}

describe("parseUntil", () => {
  it("reads its words, its operator and its goal, and writes them back", () => {
    for (const text of ["# failed = 0", "Test Files # failed = 0", "#% >= 100", "# errors <= 3"]) {
      const until = parseUntil(text)
      expect(until).not.toBeNull()
      expect(untilText(until as Until)).toBe(text)
    }
    expect(parseUntil("  #   failed=0 ")).toEqual({ words: "# failed", op: "=", goal: 0 })
  })

  it("needs exactly one #, then an operator and a number", () => {
    expect(parseUntil("failed = 0")).toBeNull()
    expect(parseUntil("# of # = 0")).toBeNull()
    expect(parseUntil("# failed")).toBeNull()
    expect(parseUntil("# failed = zero")).toBeNull()
    expect(parseUntil("")).toBeNull()
  })
})

describe("readNumber", () => {
  it("reads the last match, ANSI codes out", () => {
    expect(readNumber(VITEST, { words: "# failed", op: "=", goal: 0 })).toBe(14)
    expect(readNumber(VITEST, { words: "Test Files # failed", op: "=", goal: 0 })).toBe(3)
    expect(readNumber("3 failed\nthen\n1 failed", { words: "# failed", op: "=", goal: 0 })).toBe(1)
  })

  it("reads thousands separators and decimals", () => {
    expect(readNumber("Tests  1,234 passed", { words: "# passed", op: ">=", goal: 0 })).toBe(1234)
    expect(readNumber("took 11.82s", { words: "#s", op: "<=", goal: 5 })).toBe(11.82)
  })

  it("reads a plural word in its singular, and the other way around", () => {
    expect(readNumber(TSC, { words: "# errors", op: "=", goal: 0 })).toBe(1)
    expect(readNumber(ESLINT, { words: "# problems", op: "=", goal: 0 })).toBe(1)
    expect(readNumber("✖ 3 problems", { words: "# problem", op: "=", goal: 0 })).toBe(3)
  })

  it("matches any run of spaces, and the rest literally", () => {
    const until = { words: "(a* \\b) # x[1]", op: "=", goal: 0 } as const
    expect(readNumber("(a*    \\b) 7 x[1]", until)).toBe(7)
    expect(readNumber("aaa \\b 7 x1", until)).toBeNull()
  })

  it("is null without a match, and never reads a number inside a word or a version", () => {
    expect(readNumber("all good", { words: "# failed", op: "=", goal: 0 })).toBeNull()
    expect(readNumber("v1.2.3 failed", { words: "# failed", op: "=", goal: 0 })).toBeNull()
    expect(readNumber("unfailed 3 failedness", { words: "# failed", op: "=", goal: 0 })).toBeNull()
  })
})

describe("measuredValue", () => {
  const failed = { words: "# failed", op: "=", goal: 0 } as const

  it("is 0 when the number is missing, the check exits with 0 and 0 meets the goal", () => {
    expect(measuredValue("All tests passed", failed, 0)).toBe(0)
  })

  it("is unknown otherwise", () => {
    expect(measuredValue("All tests passed", failed, 1)).toBeNull()
    expect(measuredValue("", { words: "#%", op: ">=", goal: 100 }, 0)).toBeNull()
    expect(measuredValue("", failed, null)).toBeNull()
  })
})

describe("meets and isBetter", () => {
  it("compare with the goal", () => {
    expect(meets({ words: "#", op: "=", goal: 0 }, 0)).toBe(true)
    expect(meets({ words: "#", op: "=", goal: 0 }, 1)).toBe(false)
    expect(meets({ words: "#", op: "<=", goal: 3 }, 2)).toBe(true)
    expect(meets({ words: "#", op: ">=", goal: 100 }, 99.5)).toBe(false)
    expect(isBetter({ words: "#", op: "=", goal: 0 }, 3, 11)).toBe(true)
    expect(isBetter({ words: "#", op: "=", goal: 0 }, 11, 11)).toBe(false)
    expect(isBetter({ words: "#", op: ">=", goal: 100 }, 86, 85.5)).toBe(true)
    expect(isBetter({ words: "#", op: "<=", goal: 5 }, 9, 7)).toBe(false)
  })
})

describe("numbersIn", () => {
  it("gives every number of a line, where it starts", () => {
    expect(numbersIn("      Tests  14 failed | 612 passed (626)")).toEqual([
      { at: 13, text: "14", value: 14 },
      { at: 25, text: "612", value: 612 },
      { at: 37, text: "626", value: 626 },
    ])
    expect(numbersIn("v1.2.3 x86 took 1,234.5 ms")).toEqual([
      { at: 16, text: "1,234.5", value: 1234.5 },
    ])
  })
})

describe("untilFromClick", () => {
  it("names a number of vitest by the words after it", () => {
    expect(untilText(click(VITEST, 2, "14"))).toBe("# failed = 0")
  })

  it("adds the words before it when the pattern would read another number", () => {
    expect(untilText(click(VITEST, 1, "3"))).toBe("Test Files # failed = 0")
    expect(readNumber(VITEST, click(VITEST, 1, "3"))).toBe(3)
    expect(untilText(click(VITEST, 2, "612"))).toBe("# passed = 0")
    expect(untilText(click(JEST, 0, "1"))).toBe("Test Suites: # failed = 0")
    expect(untilText(click(JEST, 1, "2"))).toBe("# failed = 0")
  })

  it("stops at a separator", () => {
    expect(untilText(click(PYTEST, 0, "3"))).toBe("# failed = 0")
    expect(untilText(click(ESLINT, 3, "1"))).toBe("# problem = 0")
  })

  it("takes two words at most", () => {
    const until = click(TSC, 2, "1")
    expect(untilText(until)).toBe("# error in = 0")
    expect(readNumber("Found 3 errors in 2 files.", until)).toBe(3)
  })

  it("proposes 100 % when % follows the number", () => {
    const until = click(COVERAGE, 0, "85.5")
    expect(untilText(until)).toBe("Statements : #% >= 100")
    expect(readNumber(COVERAGE, until)).toBe(85.5)
  })

  it("takes the words before a number with none after", () => {
    expect(untilText(click("Coverage: 85 | ok", 0, "85"))).toBe("Coverage: # = 0")
  })

  it("reads what it wrote, every time", () => {
    for (const [output, line, text] of [
      [VITEST, 1, "3"],
      [VITEST, 2, "14"],
      [PYTEST, 0, "41"],
      [JEST, 1, "10"],
      [COVERAGE, 2, "90"],
    ] as const) {
      const until = parseUntil(untilText(click(output, line, text)))
      expect(until).not.toBeNull()
      expect(readNumber(output, until as Until)).toBe(Number(text))
    }
  })
})
