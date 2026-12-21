import { assert, describe, it } from "@effect/vitest"
import type { CheckEnd } from "./Check.ts"
import {
  CHECK_ROUNDS_KEPT,
  type CheckAttempt,
  type CheckRound,
  checkedStateOf,
  failedNamesOf,
  filesNamed,
  isTestFile,
  NO_RUN_CHECKS,
  stateOfRound,
  withRound,
} from "./RunChecks.ts"

const exit = (code: number): CheckEnd => ({ _tag: "Exited", code })

/** A command of a round that ended with `end`, and a second try that ended with `second`. */
const tried = (name: string, end: CheckEnd, second: CheckEnd | null = null): CheckAttempt => ({
  name,
  run: name,
  end,
  durationMs: 1,
  stdout: "",
  stderr: "",
  second: second === null ? null : { end: second, durationMs: 1, stdout: "", stderr: "" },
})

const roundOf = (n: number, attempts: ReadonlyArray<CheckAttempt>): CheckRound => ({
  n,
  at: n,
  state: stateOfRound(attempts, null, null),
  attempts,
  before: null,
  after: null,
  moved: [],
  partial: false,
})

describe("the state of a round", () => {
  it("is passed, flaky, unsettled or failed, in that order of precedence", () => {
    const ok = tried("test", exit(0))
    const flaky = tried("types", exit(1), exit(0))
    const failed = tried("lint", exit(1), exit(1))
    assert.strictEqual(stateOfRound([ok], null, null), "passed")
    assert.strictEqual(stateOfRound([ok, flaky], null, null), "flaky")
    assert.strictEqual(stateOfRound([ok], "a", "b"), "unsettled")
    assert.strictEqual(stateOfRound([ok, flaky], "a", "b"), "unsettled")
    assert.strictEqual(stateOfRound([ok, flaky, failed], "a", "b"), "failed")
    assert.strictEqual(
      stateOfRound([tried("t", { _tag: "TimedOut", seconds: 1 })], null, null),
      "failed",
    )
    // A stamp that could not be taken tells nothing.
    assert.strictEqual(stateOfRound([ok], null, "b"), "passed")
    assert.strictEqual(stateOfRound([], null, null), "passed")
  })

  it("names the commands that did not pass", () => {
    const round = roundOf(1, [
      tried("test", exit(1)),
      tried("types", exit(0)),
      tried("x", exit(127)),
    ])
    assert.deepStrictEqual(failedNamesOf(round), ["test", "x"])
  })

  it("says repaired only for a round that passed right after the repair", () => {
    assert.strictEqual(checkedStateOf({ state: "passed" }, true), "repaired")
    assert.strictEqual(checkedStateOf({ state: "passed" }, false), "passed")
    assert.strictEqual(checkedStateOf({ state: "flaky" }, true), "flaky")
    assert.strictEqual(checkedStateOf({ state: "failed" }, true), "failed")
  })

  it("keeps the last rounds only", () => {
    let checks = NO_RUN_CHECKS
    for (let n = 1; n <= CHECK_ROUNDS_KEPT + 2; n++) {
      checks = withRound(checks, roundOf(n, [tried("test", exit(0))]))
    }
    assert.lengthOf(checks.rounds, CHECK_ROUNDS_KEPT)
    assert.strictEqual(checks.rounds[0]?.n, 3)
    assert.strictEqual(checks.rounds.at(-1)?.n, CHECK_ROUNDS_KEPT + 2)
  })
})

describe("isTestFile", () => {
  it("knows a test by its path", () => {
    for (const path of [
      "src/billing/total.test.mjs",
      "invoice.spec.ts",
      "pkg/total_test.go",
      "tests/test_total.py",
      "test_total.py",
      "src/tests/helpers.js",
      "src/__tests__/total.js",
    ]) {
      assert.isTrue(isTestFile(path), path)
    }
  })

  it("does not take code for a test", () => {
    for (const path of ["src/total.mjs", "src/testing/kit.ts", "attest.ts", "src/contest_x.js"]) {
      assert.isFalse(isTestFile(path), path)
    }
  })

  it("names the files that changed, tests first, 20 at most and how many more", () => {
    assert.deepStrictEqual(filesNamed(["b.ts", "a.ts", "src/a.test.ts", "b.ts"]), {
      files: ["src/a.test.ts", "a.ts", "b.ts"],
      more: 0,
    })
    const many = Array.from({ length: 25 }, (_, n) => `f${String(n).padStart(2, "0")}.ts`)
    const named = filesNamed(many)
    assert.deepStrictEqual([named.files.length, named.files[0], named.more], [20, "f00.ts", 5])
  })
})
