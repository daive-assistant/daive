import { assert, describe, it } from "@effect/vitest"
import { idleRules } from "./idle.ts"
import {
  pluginTestPaths,
  pluginTests,
  realTree,
  type Tree,
  teamTestsJudged,
  teamTestViolations,
} from "./team-tests.rules.ts"

describe("a test that starts plugins its own does not declare", () => {
  const tests = pluginTests(pluginTestPaths(), realTree())

  it("is found in the repository", () => {
    assert.deepStrictEqual(idleRules(teamTestsJudged(tests)), [])
  })

  it("is named *.team.test.ts, and no other test is", () => {
    assert.deepStrictEqual(teamTestViolations(tests), [])
  })
})

describe("the rule", () => {
  const FILES: Readonly<Record<string, string>> = {
    "examples/team/daive.config.ts": `export default { plugins: ["@x/a", ["@x/b", { on: true }]] }`,
    "plugins/a/test/fixtures/own/daive.config.ts": `export default { plugins: ["../../.."] }`,
    "plugins/a/test/fixtures/near/daive.config.ts": `export default { plugins: ["../../../../b"] }`,
    "plugins/a/test/fixtures/app.ts": `export const P = new URL("./near", import.meta.url)`,
  }
  const startedOf = (text: string, needs: Readonly<Record<string, ReadonlyArray<string>>> = {}) => {
    const path = "plugins/a/test/one.test.ts"
    const files: Readonly<Record<string, string>> = { ...FILES, [path]: text }
    const tree: Tree = {
      plugins: new Map([
        ["@x/a", "plugins/a"],
        ["@x/b", "plugins/b"],
        ["@x/c", "plugins/c"],
      ]),
      dependencies: (folder) => new Set(needs[folder] ?? []),
      read: (file) => files[file],
    }
    return pluginTests([path], tree)[0]
  }

  it("reads the project a test names, and the plugins it lists", () => {
    const test = startedOf(`const P = new URL("../../../examples/team", import.meta.url)`)
    assert.deepStrictEqual(test?.others, ["plugins/b"])
    assert.deepStrictEqual([...(test?.projects ?? [])], ["examples/team"])
  })

  it("reads what a fixture it imports names, and a list of folders", () => {
    assert.deepStrictEqual(startedOf(`import { P } from "./fixtures/app.ts"`)?.others, [
      "plugins/b",
    ])
    assert.deepStrictEqual(startedOf(`["../../c", ".."].map((one) => one)`)?.others, ["plugins/c"])
  })

  it("leaves its own plugin and those it declares, by another one included", () => {
    assert.deepStrictEqual(startedOf(`new URL("./fixtures/own", import.meta.url)`)?.others, [])
    const needs = { "plugins/a": ["@x/c"], "plugins/c": ["@x/b"] }
    assert.deepStrictEqual(startedOf(`import { P } from "./fixtures/app.ts"`, needs)?.others, [])
  })

  it("does not take a path in a comment for one", () => {
    assert.deepStrictEqual(startedOf(`/** As "../../b" does. */ const a = 1`)?.others, [])
  })

  it("asks for the name, and refuses it where it says nothing", () => {
    const of = (path: string, others: ReadonlyArray<string>) =>
      teamTestViolations([
        { path, others, plugin: "plugins/a", projects: new Set(), plugins: new Set() },
      ]).length
    assert.strictEqual(of("plugins/a/test/one.test.ts", ["plugins/b"]), 1)
    assert.strictEqual(of("plugins/a/test/one.team.test.ts", []), 1)
    assert.strictEqual(of("plugins/a/test/one.team.test.ts", ["plugins/b"]), 0)
    assert.strictEqual(of("plugins/a/test/one.test.ts", []), 0)
  })
})
