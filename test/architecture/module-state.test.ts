import { assert, describe, it } from "@effect/vitest"
import { idleRules } from "./idle.ts"
import { pluginsWithManifest } from "./layout.ts"
import { moduleStateJudged, moduleStateViolations } from "./module-state.rules.ts"
import { sourcesOf } from "./scan.ts"

describe("module state", () => {
  const sources = sourcesOf(...pluginsWithManifest().map((folder) => `${folder}/src`))

  it("reads every plugin of the repository, hello included", () => {
    assert.deepStrictEqual(idleRules(moduleStateJudged(sources)), [])
    assert.isTrue(
      sources.some((s) => s.path.startsWith("examples/hello/plugins/hello/src/server/")),
    )
  })

  it("is kept by no plugin of the repository", () => {
    assert.deepStrictEqual(
      moduleStateViolations(sources).map((v) => `${v.path}:${v.line}: ${v.message}`),
      [],
    )
  })
})

describe("the module state rules reject", () => {
  const SERVER = "examples/demo/plugins/demo/src/server/a.ts"
  const SHARED = "plugins/demo/src/shared/a.ts"
  const check = (text: string, path = SERVER) =>
    moduleStateViolations([{ path, text }]).map((v) => `${v.path}:${v.line}: ${v.message}`)

  it("a let or a var at the top level of a module, with its file and its line", () => {
    const [first, second, ...others] = check(
      `export const a = 1\n\nlet count = 0\nexport var seen = false`,
    )
    assert.deepStrictEqual(others, [])
    assert.match(first ?? "", new RegExp(`^${SERVER}:3: \`let\` at the top level`))
    assert.match(second ?? "", new RegExp(`^${SERVER}:4: \`var\` at the top level`))
    assert.lengthOf(check(`let x = 0`, SHARED), 1)
  })

  it("a new Map, Set, WeakMap or WeakSet at the top level of a module, unless it is read only", () => {
    assert.lengthOf(check(`const seen = new Map<string, number>()`), 1)
    assert.lengthOf(check(`export const ids = new Set(["a"])`), 1)
    assert.lengthOf(check(`const cache = new WeakMap<object, number>()`), 1)
    assert.lengthOf(check(`const cache: ReadonlyMap<string, number> = new WeakMap()`), 1)
    assert.lengthOf(
      check(`const table = build(\n  new Map([["a", 1]]),\n)\nconst other = new Set()`),
      2,
    )
    assert.deepStrictEqual(check(`const a: ReadonlyMap<string, number> = new Map([["a", 1]])`), [])
    assert.deepStrictEqual(
      check(`export const ORDER: ReadonlySet<string> = new Set(\n  ["a", "b"].map((x) => x),\n)`),
      [],
    )
    assert.deepStrictEqual(
      check(
        `const ORDER: ReadonlyMap<string, number> = new Map(\n  rows.map((row, i) => [row.id, i]),\n)`,
      ),
      [],
    )
  })

  it("work that outlives the layer, wherever it stands", () => {
    for (const call of [
      `Effect.runFork(program)`,
      `Effect.runPromise(program)`,
      `Effect.runSync(program)`,
      `Effect.forkDetach(program)`,
      `setInterval(tick, 1000)`,
      `setTimeout(() => {}, 10)`,
      `process.on("exit", stop)`,
    ]) {
      assert.lengthOf(check(`export const f = () => {\n  ${call}\n}`), 1, call)
      assert.lengthOf(check(call), 1, call)
    }
  })

  it("names the line of a violation inside a function", () => {
    assert.match(
      check(
        `export const f = () => {\n  return 1\n}\nexport const g = () => {\n  setTimeout(f, 1)\n}`,
      )[0] ?? "",
      new RegExp(`^${SERVER}:5: setTimeout`),
    )
  })
})

describe("the module state rules accept", () => {
  const SERVER = "examples/demo/plugins/demo/src/server/a.ts"
  const check = (text: string, path = SERVER) =>
    moduleStateViolations([{ path, text }]).map((v) => `${v.path}:${v.line}: ${v.message}`)

  it("state kept in a function, a layer or a loop", () => {
    assert.deepStrictEqual(
      check(
        [
          `export const make = () => {`,
          `  let count = 0`,
          `  const seen = new Map<string, number>()`,
          `  for (let i = 0; i < 3; i++) count += i`,
          `  return { count, seen }`,
          `}`,
          `export const table = () => new Set<string>()`,
          `export function fresh() {`,
          `  return new Map()`,
          `}`,
          `export class Box {`,
          `  value = new Map()`,
          `}`,
        ].join("\n"),
      ),
      [],
    )
  })

  it("the words in a comment, a string or a template, as the text of a file for an editor", () => {
    assert.deepStrictEqual(
      check(
        [
          `// let count = 0; setTimeout(f, 1); const m = new Map()`,
          `export const NODE_SHIM = \``,
          `declare var process: { on(event: string): unknown }`,
          `declare function setTimeout(callback: () => void): unknown`,
          `declare function setInterval(callback: () => void): unknown`,
          `let x = new Map()`,
          `\``,
          `export const HARNESS = "let code = 0; setTimeout(done)"`,
          `declare let ambient: number`,
        ].join("\n"),
      ),
      [],
    )
  })

  it("a runtime, a test, a web side and a sandbox entry: they are not reloaded", () => {
    const text = `let count = 0\nconst seen = new Map()\nsetTimeout(f, 1)`
    for (const path of [
      "examples/demo/plugins/demo/src/runtime/core.ts",
      "plugins/demo/src/server/a.test.ts",
      "plugins/demo/src/shared/a.test.tsx",
      "plugins/demo/src/web/a.tsx",
      "plugins/demo/src/sandbox/index.ts",
      "plugins/demo/test/a.ts",
    ]) {
      assert.deepStrictEqual(check(text, path), [], path)
    }
  })
})

describe("the module state judgement", () => {
  it("names a plugin whose sides hold no source", () => {
    const [message, ...others] = idleRules(
      moduleStateJudged(
        [{ path: "plugins/a/src/server/index.ts", text: "" }],
        ["plugins/a", "plugins/b"],
      ),
    )
    assert.deepStrictEqual(others, [])
    assert.match(message ?? "", /module state: plugins\/b\/src\/\{server,shared\}: judged nothing/)
  })

  it("counts neither tests nor a runtime as something judged", () => {
    assert.lengthOf(
      idleRules(
        moduleStateJudged(
          [
            { path: "plugins/a/src/server/a.test.ts", text: "" },
            { path: "plugins/a/src/runtime/core.ts", text: "" },
          ],
          ["plugins/a"],
        ),
      ),
      1,
    )
  })
})
