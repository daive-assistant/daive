import type { TryOutput } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import { parseUntil, type Until, untilFromClick, untilText } from "../../shared/until.ts"
import { numberContext, TRY_LINES, tryLinesOf, triedValue, verdictOf } from "./tryOutput.ts"

const UNTIL = parseUntil("# failed = 0") as Until

const VITEST = [
  "\u001b[31m FAIL \u001b[39m src/auth/redirect.test.ts",
  " Test Files  3 failed | 41 passed (44)",
  "      Tests  14 failed | 612 passed (626)",
  "   Duration  11.82s",
  "",
].join("\n")

const output = (over: Partial<TryOutput>): TryOutput => ({
  stdout: "",
  stderr: "",
  end: null,
  durationMs: 0,
  ...over,
})

const exited = (code: number) => ({ _tag: "Exited", code }) as const

describe("tryLinesOf", () => {
  it("gives each line without its ANSI codes, with its numbers, stdout then stderr", () => {
    const lines = tryLinesOf({ stdout: VITEST, stderr: "warn 2 deprecated\n" })
    assert.deepStrictEqual(
      lines.map((line) => [line.source, line.index, line.text]),
      [
        ["stdout", 0, " FAIL  src/auth/redirect.test.ts"],
        ["stdout", 1, " Test Files  3 failed | 41 passed (44)"],
        ["stdout", 2, "      Tests  14 failed | 612 passed (626)"],
        ["stdout", 3, "   Duration  11.82s"],
        ["stderr", 0, "warn 2 deprecated"],
      ],
    )
    assert.deepStrictEqual(
      lines[2]?.numbers.map((one) => one.text),
      ["14", "612", "626"],
    )
  })

  it("keeps the last 400 lines, each still where it is in its output", () => {
    const many = Array.from({ length: 450 }, (_, n) => `line ${n}`).join("\n")
    const lines = tryLinesOf({ stdout: many, stderr: "" })
    assert.strictEqual(lines.length, TRY_LINES)
    assert.strictEqual(lines[0]?.index, 50)
    assert.strictEqual(lines[0]?.text, "line 50")
  })

  it("a click on a kept line writes what untilFromClick writes on its output", () => {
    const lines = tryLinesOf({ stdout: VITEST, stderr: "" })
    const line = lines[2] as (typeof lines)[number]
    const number = line.numbers[0] as (typeof line.numbers)[number]
    assert.strictEqual(
      untilText(untilFromClick(VITEST, line.index, number.at)),
      "# failed = 0",
    )
  })
})

describe("numberContext", () => {
  it("reads a number with the words after it, up to a separator", () => {
    const line = "      Tests  14 failed | 612 passed (626)"
    assert.strictEqual(numberContext(line, line.indexOf("14"), "14"), "14 failed")
    assert.strictEqual(numberContext(line, line.indexOf("612"), "612"), "612 passed")
  })

  it("reads a number at the end of what names it with the words before it", () => {
    const line = "Coverage: lines (82)"
    assert.strictEqual(numberContext(line, line.indexOf("82"), "82"), "82")
    const total = "Total errors 7"
    assert.strictEqual(numberContext(total, total.indexOf("7"), "7"), "Total errors 7")
  })

  it("keeps what is glued to the number", () => {
    const line = "All files 87.5% covered"
    assert.strictEqual(numberContext(line, line.indexOf("87.5"), "87.5"), "87.5% covered")
  })
})

describe("verdictOf", () => {
  it("runs until the try ends", () => {
    assert.deepStrictEqual(verdictOf(output({ stdout: VITEST }), UNTIL), { _tag: "Running" })
  })

  it("a command that does not exist did not run", () => {
    const missing = output({ stderr: "sh: pnpx: command not found", end: exited(127) })
    assert.deepStrictEqual(verdictOf(missing, UNTIL), { _tag: "NotRun" })
    const notStarted = output({ end: { _tag: "NotStarted", reason: "spawn failed" } })
    assert.deepStrictEqual(verdictOf(notStarted, null), { _tag: "NotRun" })
  })

  it("a try past its time says so", () => {
    const late = output({ end: { _tag: "TimedOut", seconds: 600 } })
    assert.deepStrictEqual(verdictOf(late, UNTIL), { _tag: "TimedOut" })
  })

  it("with a number, reads it as the measure would, and says whether it already passes", () => {
    const failing = verdictOf(output({ stdout: VITEST, end: exited(1) }), UNTIL)
    assert.deepStrictEqual(failing, {
      _tag: "Ended",
      code: 1,
      value: 14,
      passes: false,
      noMatch: false,
    })
    const quiet = verdictOf(output({ stdout: "all good\n", end: exited(0) }), UNTIL)
    assert.deepStrictEqual(quiet, {
      _tag: "Ended",
      code: 0,
      value: 0,
      passes: true,
      noMatch: false,
    })
  })

  it("a number that matches nothing is told", () => {
    const words = parseUntil("# errors = 0") as Until
    const ended = verdictOf(output({ stdout: VITEST, end: exited(1) }), words)
    assert.deepStrictEqual(ended, {
      _tag: "Ended",
      code: 1,
      value: null,
      passes: false,
      noMatch: true,
    })
  })

  it("without a number, the command passes when it exits with 0", () => {
    assert.deepStrictEqual(verdictOf(output({ end: exited(0) }), null), {
      _tag: "Ended",
      code: 0,
      value: null,
      passes: true,
      noMatch: false,
    })
  })
})

describe("triedValue", () => {
  it("reads stdout first, then stderr", () => {
    const both = output({ stdout: "3 failed\n", stderr: "5 failed\n", end: exited(1) })
    assert.strictEqual(triedValue(both, UNTIL), 3)
    const err = output({ stdout: "", stderr: "5 failed\n", end: exited(1) })
    assert.strictEqual(triedValue(err, UNTIL), 5)
  })
})
