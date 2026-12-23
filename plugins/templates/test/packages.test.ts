import { rmSync } from "node:fs"
import { dirname, join } from "node:path"
import { pluginClient, TestApp } from "@daive/sandbox/testing"
import { afterAll, assert, layer } from "@effect/vitest"
import { Effect } from "effect"
import { TemplatesPlugin } from "../src/shared/index.ts"
import { PLUGINS, templateText, testHome, viewText, writeTree } from "./fixtures.ts"

/** The packages of the project, which a template may import: those its `package.json` lists. */
const world = testHome()
afterAll(() => rmSync(world.home, { recursive: true, force: true }))

/** The folder the templates' own folder is in: the project's, in the real app. */
const project = dirname(world.templates)
const own = (name: string, view: string, files: Readonly<Record<string, string>> = {}) =>
  writeTree(join(world.templates, name), {
    "template.json": templateText(),
    "src/index.tsx": view,
    ...files,
  })
/** A package installed in the project, its `package.json` completed with `over`. */
const installed = (
  name: string,
  files: Readonly<Record<string, string>>,
  over: Readonly<Record<string, unknown>> = {},
) =>
  writeTree(join(project, "node_modules", name), {
    "package.json": JSON.stringify({ name, version: "1.0.0", main: "index.js", ...over }),
    ...files,
  })
const listed = (names: ReadonlyArray<string>) =>
  writeTree(project, {
    "package.json": JSON.stringify({
      dependencies: Object.fromEntries(names.map((name) => [name, "*"])),
      devDependencies: { "only-dev": "*" },
    }),
  })

listed([
  "@scope/flow",
  "charts",
  "late",
  "missing",
  "needs-node",
  "tries-node",
  "react",
  "react-dom",
  "@daive/sdk",
])
installed(
  "@scope/flow",
  {
    "index.js": [
      `import { useState } from "react"`,
      `import { createPortal } from "react-dom"`,
      `import { deep } from "deep"`,
      `import "./base.css"`,
      `export const Flow = () => { useState(0); return createPortal(deep, document.body) }`,
      `export const later = () => import("./later.js")`,
      `export const unused = "FLOW-UNUSED"`,
    ].join("\n"),
    "later.js": `export default "FLOW-LATER"`,
    "base.css": ".flow{color:red}",
    "theme.css": ".flow{color:blue}",
  },
  { type: "module", sideEffects: ["*.css"] },
)
installed("deep", { "index.js": `exports.deep = "DEEP-1"` })
installed("charts", {
  "index.js": `const { useState } = require("react"); exports.Chart = () => useState("CHART-1")[0]`,
})
installed(
  "needs-node",
  { "index.js": `import { readFileSync } from "node:fs"\nexport const read = readFileSync` },
  { type: "module" },
)
installed("tries-node", {
  "index.js": `let fs = null; try { fs = require("node:fs") } catch {}\nexports.words = fs ? "" : "WITHOUT-NODE"`,
})
installed("only-dev", { "index.js": `exports.x = 1` })

const using = (specifier: string) =>
  viewText("x", `import * as it from ${JSON.stringify(specifier)}\nconsole.log(it)`)

own(
  "flow",
  [
    `import { Flow, later } from "@scope/flow"`,
    `import "@scope/flow/theme.css"`,
    `import "./look.css"`,
    `export default function View() { later(); return <Flow /> }`,
  ].join("\n"),
  { "src/look.css": ".flow{color:green}" },
)
own("chart", using("charts"))
own("late", using("late"))
own("missing", using("missing"))
own("needs-node", using("needs-node"))
own("tries-node", using("tries-node"))
own("plain", viewText("Plain"))
const REFUSED = {
  "not-listed": "deep",
  "for-development": "only-dev",
  "of-daive": "@daive/sdk/ui",
  "out-of-a-package": "charts/../deep",
}
for (const [name, specifier] of Object.entries(REFUSED)) own(name, using(specifier))

const compile = (name: string) =>
  Effect.flatMap(pluginClient(TemplatesPlugin), (templates) => templates.CompileTemplate({ name }))
const codeOf = (name: string) =>
  Effect.map(compile(name), (made) =>
    made._tag === "Compiled" ? made.code : assert.fail(JSON.stringify(made.problems)),
  )
const problemOf = (name: string) =>
  Effect.map(compile(name), (made) =>
    made._tag === "Failed" ? made.problems[0] : assert.fail("It compiled."),
  )
const times = (text: string, one: string) => text.split(one).length - 1

layer(TestApp({ plugins: PLUGINS, home: world.home }), { excludeTestServices: true })(
  "the packages of the project in a template",
  (it) => {
    it.effect("holds a package, what it needs and what it loads later, and one React", () =>
      Effect.gen(function* () {
        const { js } = yield* codeOf("flow")
        const plain = yield* codeOf("plain")
        assert.include(js, "DEEP-1")
        assert.include(js, "FLOW-LATER")
        assert.notInclude(js, "FLOW-UNUSED")
        const react = "react.transitional.element"
        assert.strictEqual(times(js, react), times(plain.js, react))
      }),
    )

    it.effect("puts the package's stylesheets in the order of the imports, before its own", () =>
      Effect.gen(function* () {
        const { css } = yield* codeOf("flow")
        const at = ["red", "blue", "green"].map((color) => css.indexOf(`.flow{color:${color}}`))
        assert.notInclude(at, -1)
        assert.deepStrictEqual(
          at,
          at.toSorted((a, b) => a - b),
        )
      }),
    )

    for (const [name, specifier] of Object.entries(REFUSED)) {
      it.effect(`refuses a package a template may not import: ${name}`, () =>
        Effect.gen(function* () {
          const problem = yield* problemOf(name)
          assert.include(problem?.message ?? "", `"${specifier}" cannot be imported`)
          assert.deepStrictEqual([problem?.file, problem?.line], ["src/index.tsx", 1])
        }),
      )
    }

    it.effect("says that a package is not installed, or needs more than a browser", () =>
      Effect.gen(function* () {
        const missing = yield* problemOf("missing")
        assert.include(missing?.message ?? "", `is "missing" installed`)
        assert.deepStrictEqual([missing?.file, missing?.line], ["src/index.tsx", 1])
        const node = yield* problemOf("needs-node")
        assert.include(node?.message ?? "", `needs-node/index.js imports "node:fs"`)
        assert.notInclude(node?.message ?? "", world.home)
      }),
    )

    it.effect("leaves a package do without what it only tries", () =>
      Effect.gen(function* () {
        assert.include((yield* codeOf("tries-node")).js, "WITHOUT-NODE")
      }),
    )

    it.effect("compiles again once a package is installed, or another version of it", () =>
      Effect.gen(function* () {
        yield* problemOf("late")
        installed("late", { "index.js": `exports.words = "LATE-1"` })
        assert.include((yield* codeOf("late")).js, "LATE-1")
        installed("late", { "index.js": `exports.words = "LATE-2"` }, { version: "2.0.0" })
        assert.include((yield* codeOf("late")).js, "LATE-2")
        // Of a package it needs, only what the package manager wrote says it.
        assert.include((yield* codeOf("flow")).js, "DEEP-1")
        installed("deep", { "index.js": `exports.deep = "DEEP-2"` }, { version: "2.0.0" })
        writeTree(project, { "node_modules/.package-lock.json": `{ "deep": "2.0.0" }` })
        assert.include((yield* codeOf("flow")).js, "DEEP-2")
      }),
    )
  },
)
