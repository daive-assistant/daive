import { assert, describe, it } from "@effect/vitest"
import { launchableOfAction } from "../actions/Action.ts"
import { launchableIssues } from "../actions/issues.ts"
import { literal } from "../values/Text.ts"
import { type CheckEnd, type Checks, checksIssues, passedEnd, ranAndFailed } from "./Check.ts"

/** Each issue as `<code>@<at>`. */
const said = (checks: Checks) => checksIssues(checks).map((issue) => `${issue.code}@${issue.at}`)

describe("checksIssues", () => {
  it("says nothing of good checks", () => {
    assert.deepStrictEqual(
      said({
        commands: [
          { name: "test", run: "pnpm test --filter billing" },
          { name: "types-2", run: "pnpm typecheck", timeout: 300 },
        ],
      }),
      [],
    )
  })

  it("says each error at its place", () => {
    assert.deepStrictEqual(
      said({
        commands: [
          { name: "Test", run: "pnpm test" },
          { name: "types", run: "   " },
          { name: "types", run: "x".repeat(2001) },
          { name: "-lint", run: "pnpm lint", timeout: 0 },
          { name: "slow", run: "sleep 1", timeout: 1801 },
          { name: "half", run: "true", timeout: 1.5 },
        ],
      }),
      [
        "core.checks.issue.tooMany@checks.commands",
        "core.checks.issue.nameInvalid@checks.commands.0.name",
        "core.checks.issue.runEmpty@checks.commands.1.run",
        "core.checks.issue.nameDuplicate@checks.commands.2.name",
        "core.checks.issue.runTooLong@checks.commands.2.run",
        "core.checks.issue.nameInvalid@checks.commands.3.name",
        "core.checks.issue.timeoutInvalid@checks.commands.3.timeout",
        "core.checks.issue.timeoutInvalid@checks.commands.4.timeout",
        "core.checks.issue.timeoutInvalid@checks.commands.5.timeout",
      ],
    )
  })

  it("asks for one check at least", () => {
    assert.deepStrictEqual(said({ commands: [] }), ["core.checks.issue.none@checks.commands"])
  })

  it("is among the core's issues of a launchable that declares checks", () => {
    const launchable = launchableOfAction("agent", {
      name: "fix",
      label: literal("Fix"),
      description: literal("Fix"),
      inputs: [],
      outputs: [],
      bindings: [],
      effects: "local",
      issues: [],
      checks: { commands: [{ name: "test", run: "" }] },
    })
    assert.deepStrictEqual(launchable.checks, { commands: [{ name: "test", run: "" }] })
    assert.deepStrictEqual(
      launchableIssues(launchable, { kinds: [] }).map((issue) => issue.at),
      ["checks.commands.0.run"],
    )
  })
})

describe("how a command ended", () => {
  const ends: ReadonlyArray<readonly [CheckEnd, boolean, boolean]> = [
    [{ _tag: "Exited", code: 0 }, true, false],
    [{ _tag: "Exited", code: 1 }, false, true],
    [{ _tag: "Exited", code: 126 }, false, false],
    [{ _tag: "Exited", code: 127 }, false, false],
    [{ _tag: "TimedOut", seconds: 1 }, false, true],
    [{ _tag: "NotStarted", reason: "no shell" }, false, false],
  ]
  it("passes on exit 0 alone, and fails of itself only when it could run", () => {
    for (const [end, passes, failsItself] of ends) {
      assert.deepStrictEqual([passedEnd(end), ranAndFailed(end)], [passes, failsItself])
    }
  })
})
