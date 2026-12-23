import { rmSync } from "node:fs"
import { dirname, join } from "node:path"
import { pluginClient, TestApp } from "@daive/sandbox/testing"
import { afterAll, assert, layer } from "@effect/vitest"
import { Effect } from "effect"
import { TYPES_LIMITS } from "../src/server/application/packageTypes.ts"
import { TemplatesPlugin } from "../src/shared/index.ts"
import { link, PLUGINS, testHome, writeTree } from "./fixtures.ts"

/** The declarations of the project's packages, which the editor of a template completes with. */
const world = testHome()
afterAll(() => rmSync(world.home, { recursive: true, force: true }))

const SECRET = "SECRET-OUTSIDE"
writeTree(world.outside, { "secret.d.ts": `export type Secret = "${SECRET}"\n` })

const project = dirname(world.templates)
const installed = (
  name: string,
  files: Readonly<Record<string, string>>,
  over: Readonly<Record<string, unknown>> = {},
) =>
  writeTree(join(project, "node_modules", name), {
    "package.json": JSON.stringify({ name, version: "1.0.0", ...over }),
    "index.js": "export {}",
    ...files,
  })
writeTree(project, {
  "package.json": JSON.stringify({
    dependencies: Object.fromEntries(
      ["@scope/flow", "apart", "plain", "huge", "many", "missing", "react", "react-dom"].map(
        (name) => [name, "*"],
      ),
    ),
    devDependencies: { "@types/apart": "*" },
  }),
})
installed(
  "@scope/flow",
  {
    "dist/index.d.ts": [
      `import type { ReactNode } from "react"`,
      `import type { Zoom } from "zoom"`,
      `export type * from "./more.js"`,
    ].join("\n"),
    "dist/more.d.ts": "export type More = 1",
    "dist/more.d.cts": "export type More = 1",
    "dist/index.js": SECRET,
    "node_modules/nested/index.d.ts": SECRET,
  },
  {
    types: "dist/index.d.ts",
    dependencies: { "@types/zoom": "*", unnamed: "*", "../../outside": "*" },
    peerDependencies: { react: "*", "@types/react": "*" },
    scripts: { postinstall: SECRET },
  },
)
link(
  join(world.outside, "secret.d.ts"),
  join(project, "node_modules", "@scope/flow", "dist", "linked.d.ts"),
)
installed("@types/zoom", { "index.d.ts": "export type Zoom = 2" })
installed("@types/react", { "index.d.ts": "export type ReactNode = 3" })
installed("unnamed", { "index.d.ts": "export type Unnamed = 4" })
installed("apart", {})
installed("@types/apart", { "index.d.ts": "export type Apart = 5" })
installed("plain", {})
installed("huge", { "index.d.ts": `// ${"x".repeat(TYPES_LIMITS.bytes)}` })
installed(
  "many",
  Object.fromEntries(
    Array.from({ length: TYPES_LIMITS.files + 1 }, (_, index) => [`t/${index}.d.ts`, "export {}"]),
  ),
)

const typesOf = (names: ReadonlyArray<string>) =>
  Effect.flatMap(pluginClient(TemplatesPlugin), (templates) =>
    templates.ListPackageTypes({ names }),
  )

layer(TestApp({ plugins: PLUGINS, home: world.home }), { excludeTestServices: true })(
  "the declarations of the project's packages",
  (it) => {
    it.effect("gives those of a package and of what they name, inside its own folder", () =>
      Effect.gen(function* () {
        const [flow, ...others] = yield* typesOf(["@scope/flow"])
        assert.lengthOf(others, 0)
        assert.deepStrictEqual(flow?.files.map((one) => one.path).toSorted(), [
          "@scope/flow/dist/index.d.ts",
          "@scope/flow/dist/more.d.ts",
          "@scope/flow/node_modules/@types/zoom/index.d.ts",
          "@scope/flow/node_modules/@types/zoom/package.json",
          "@scope/flow/package.json",
        ])
        // No other file, no link followed, and of its `package.json` what TypeScript reads.
        assert.notInclude(JSON.stringify(flow), SECRET)
        const manifest = flow?.files.find((one) => one.path === "@scope/flow/package.json")
        assert.deepStrictEqual(JSON.parse(manifest?.content ?? ""), {
          name: "@scope/flow",
          version: "1.0.0",
          types: "dist/index.d.ts",
        })
      }),
    )

    it.effect("takes those written apart from a package", () =>
      Effect.gen(function* () {
        const [apart] = yield* typesOf(["apart"])
        assert.deepStrictEqual(apart?.files.map((one) => one.path).toSorted(), [
          "@types/apart/index.d.ts",
          "@types/apart/package.json",
        ])
      }),
    )

    it.effect("says that a package has none, or too many", () =>
      Effect.gen(function* () {
        assert.deepStrictEqual(yield* typesOf(["plain", "huge", "many", "react-dom"]), [
          { name: "plain", files: [] },
          { name: "huge", files: [] },
          { name: "many", files: [] },
          { name: "react-dom", files: [] },
        ])
      }),
    )

    it.effect("leaves out what a view cannot import, and what is not installed", () =>
      Effect.gen(function* () {
        const names = ["unnamed", "@types/zoom", "zoom", "missing", "react", "../outside", ""]
        assert.deepStrictEqual(yield* typesOf(names), [])
      }),
    )
  },
)
