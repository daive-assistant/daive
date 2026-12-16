import { assert, describe, it } from "@effect/vitest"
import {
  callsOf,
  findCycle,
  globToRegExp,
  importsOf,
  lex,
  objectKeysOf,
  packageOf,
  resolveRelative,
  sourcesOf,
  stringLiteralsOf,
} from "./scan.ts"

describe("importsOf", () => {
  const specifiers = (text: string) => importsOf(text).map((ref) => `${ref.kind}:${ref.specifier}`)

  it("reads static imports and re-exports, with or without a semicolon", () => {
    assert.deepStrictEqual(
      specifiers(
        [
          `import { a } from "one"`,
          `import b from 'two';`,
          `import * as c from "three"`,
          `import "side-effect"`,
          `export { d } from "four"`,
          `export * from "five"`,
          `import type { E } from "six"`,
          `export type { F } from "seven"`,
          `import {`,
          `  g,`,
          `  type H,`,
          `} from "eight"`,
        ].join("\n"),
      ),
      [
        "static:one",
        "static:two",
        "static:three",
        "static:side-effect",
        "static:four",
        "static:five",
        "type:six",
        "type:seven",
        "static:eight",
      ],
    )
  })

  it("reads dynamic imports, require and globs", () => {
    assert.deepStrictEqual(
      specifiers(
        [
          `const a = await import("one")`,
          `const b = require('two')`,
          `const c = import.meta.glob<{ default?: X }>("../p/*/web.tsx")`,
          `const d = import.meta.glob(["./a/*.ts", "./b/*.ts"])`,
        ].join("\n"),
      ),
      ["dynamic:one", "require:two", "glob:../p/*/web.tsx", "glob:./a/*.ts", "glob:./b/*.ts"],
    )
  })

  it("is not fooled by comments, strings, templates or regular expressions", () => {
    const text = [
      `// import { x } from "comment"`,
      `/* import { x } from "block" */`,
      `const a = 'import { x } from "string"'`,
      'const b = `import { x } from "template"`',
      `const c = /["']/.test(name) ? "ok" : 'no'`,
      `const d = 1 / 2 + "x" / 3`,
      `import { real } from "real"`,
    ].join("\n")
    assert.deepStrictEqual(specifiers(text), ["static:real"])
  })

  it("keeps the line and the names of an import", () => {
    const [ref] = importsOf(`\n\nimport { a as b, type C } from "m"\n`)
    assert.strictEqual(ref?.line, 3)
    assert.deepStrictEqual(ref?.names, ["a", "C"])
  })

  it("survives an apostrophe in JSX text", () => {
    const text = `const a = <p>don't</p>\nimport { x } from "after"\nconst b = <i>it's</i>\n`
    assert.deepStrictEqual(specifiers(text), ["static:after"])
  })
})

describe("stringLiteralsOf", () => {
  it("reads quoted strings, template parts and their lines", () => {
    const literals = stringLiteralsOf(
      ['const a = "one"', "const b = 'two'", ["const c = `three ", "$", "{x} four`"].join("")].join(
        "\n",
      ),
    )
    assert.deepStrictEqual(
      literals.map((l) => [l.value, l.line]),
      [
        ["one", 1],
        ["two", 2],
        ["three ", 3],
        [" four", 3],
      ],
    )
  })

  it("reads strings inside a template hole", () => {
    assert.deepStrictEqual(
      stringLiteralsOf(["const a = `x ", "$", '{f("inner")} y`'].join("")).map((l) => l.value),
      ["x ", "inner", " y"],
    )
  })

  it("resolves escapes to the character they stand for", () => {
    assert.deepStrictEqual(
      stringLiteralsOf(`const a = "a\\"b"`).map((l) => l.value),
      [`a"b`],
    )
  })
})

describe("callsOf", () => {
  it("returns the arguments of each call, balanced", () => {
    const calls = callsOf(
      `make("git", ["a"], { env: f(x), extendEnv: false })\nmake(other)`,
      /\bmake\b/,
    )
    assert.strictEqual(calls.length, 2)
    assert.match(calls[0]?.args ?? "", /extendEnv: false/)
    assert.strictEqual(calls[1]?.args?.trim(), "other")
  })

  it("sees a tagged template as a call without arguments", () => {
    const [call] = callsOf("ChildProcess.make`ls -la`", /\bChildProcess\.make\b/)
    assert.isDefined(call)
    assert.isUndefined(call?.args)
  })

  it("ignores a call named in a comment", () => {
    assert.deepStrictEqual(callsOf(`// make("x")\nconst a = 1`, /\bmake\b/), [])
  })
})

describe("objectKeysOf", () => {
  it("lists the keys of the top level, quoted or not, and marks a computed one", () => {
    const [keys] = objectKeysOf(
      `export default { targetLooks: { "demo.a": { Icon: x }, demo_b: 1, [name]: 2, c } }`,
      "targetLooks",
    )
    assert.deepStrictEqual(keys, ["demo.a", "demo_b", undefined, "c"])
  })
})

describe("paths", () => {
  it("resolves a relative specifier from the root of the repository", () => {
    assert.strictEqual(
      resolveRelative("packages/core/src/web/a/b.ts", "../c.ts"),
      "packages/core/src/web/c.ts",
    )
    assert.strictEqual(
      resolveRelative("packages/core/src/web/a.ts", "../server/x.ts"),
      "packages/core/src/server/x.ts",
    )
  })

  it("names the package of a path", () => {
    assert.strictEqual(packageOf("plugins/hello/src/a.ts"), "plugins/hello")
    assert.strictEqual(packageOf("examples/mine/daive.config.ts"), "examples/mine")
    assert.strictEqual(
      packageOf("examples/mine/plugins/hello/src/a.ts"),
      "examples/mine/plugins/hello",
    )
    assert.strictEqual(packageOf("packages/core/src/server/main.ts"), "packages/core")
    assert.strictEqual(packageOf("website/src/site.ts"), "website")
    assert.strictEqual(packageOf("websites/a.ts"), undefined)
    assert.strictEqual(packageOf("test/architecture/a.ts"), undefined)
  })

  it("turns a glob into a pattern", () => {
    assert.isTrue(globToRegExp("plugins/*/src/**").test("plugins/hello/src/web/index.tsx"))
    assert.isFalse(globToRegExp("plugins/*/src/**").test("plugins/a/b/src/x.ts"))
    assert.isTrue(
      globToRegExp("packages/core/src/web/**/messages.ts").test(
        "packages/core/src/web/messages.ts",
      ),
    )
    assert.isTrue(
      globToRegExp("packages/core/src/web/**/messages.ts").test(
        "packages/core/src/web/features/a/messages.ts",
      ),
    )
    assert.isFalse(globToRegExp("src/*.ts").test("src/a/b.ts"))
  })

  it("reads an alternative in braces, and a comma outside them as itself", () => {
    const plugin = globToRegExp("{plugins/*,examples/*/plugins/*}/src/**")
    assert.isTrue(plugin.test("plugins/hello/src/a.ts"))
    assert.isTrue(plugin.test("examples/demo/plugins/hello/src/web/a.tsx"))
    assert.isFalse(plugin.test("examples/demo/src/a.ts"))
    assert.isTrue(globToRegExp("a,b/*.ts").test("a,b/c.ts"))
  })
})

describe("sourcesOf", () => {
  const paths = (...folders: ReadonlyArray<string>) => sourcesOf(...folders).map(({ path }) => path)

  it("reads the sources under a folder, and the one source a path names", () => {
    assert.include(paths("test/architecture"), "test/architecture/scan.ts")
    assert.deepStrictEqual(paths("test/architecture/scan.ts"), ["test/architecture/scan.ts"])
  })

  it("reads nothing of a file that is no source, nor of a path that is not there", () => {
    assert.deepStrictEqual(paths("package.json"), [])
    assert.deepStrictEqual(paths("test/architecture/nowhere.ts", "test/nowhere"), [])
  })
})

describe("findCycle", () => {
  const graph = (edges: Record<string, ReadonlyArray<string>>) =>
    new Map(Object.entries(edges).map(([node, next]) => [node, new Set(next)]))

  it("finds a cycle and names its nodes", () => {
    assert.deepStrictEqual(findCycle(graph({ a: ["b"], b: ["c"], c: ["a"] })), ["a", "b", "c", "a"])
  })

  it("accepts a graph without one", () => {
    assert.isUndefined(findCycle(graph({ a: ["b", "c"], b: ["c"], c: [] })))
  })
})

describe("lex", () => {
  it("keeps every line of the source", () => {
    const text = "a\n/* x\ny */\n`t\nu`\nb"
    assert.strictEqual(lex(text).code.split("\n").length, text.split("\n").length)
  })
})

describe("callsOf strings", () => {
  it("lists the string literals of the arguments", () => {
    const [call] = callsOf(`defineMessages("demo.web", { a: "x" })`, /\bdefineMessages\b/)
    assert.deepStrictEqual(call?.strings, ["demo.web", "x"])
  })
})
