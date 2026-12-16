import { assert, describe, it } from "@effect/vitest"
import { idleRules } from "./idle.ts"
import { sourcesOf } from "./scan.ts"
import { FEATURES, layerViolations, SRC, webLayersJudged } from "./web-layers.rules.ts"

describe("the layers of the web", () => {
  const sources = sourcesOf(SRC)

  it("reads the web's sources", () => {
    assert.isAbove(sources.length, 5)
  })

  it("judge a file in the shell and where plugin code is loaded (idle.ts)", () => {
    assert.deepStrictEqual(idleRules(webLayersJudged(sources)), [])
  })

  it("keep the models pure, the features apart and the shell on top", () => {
    assert.deepStrictEqual(
      layerViolations(sources).map((v) => `${v.path}:${v.line}: ${v.message}`),
      [],
    )
  })
})

describe("the web layers reject", () => {
  const check = (files: Record<string, string>) =>
    layerViolations(
      Object.entries(files).map(([path, text]) => ({ path: `${SRC}/${path}`, text })),
    ).map((v) => v.message)

  it("a layer no feature has, a shell that moved, and a page while the mark says none", () => {
    const tree = [
      "features/sessions/model/a.ts",
      "features/sessions/data/atoms.ts",
      "features/sessions/components/C.tsx",
      "features/sessions/pages/P.tsx",
      "features/sessions/index.ts",
      "shell/Shell.tsx",
      "plugins/PluginsProvider.tsx",
    ].map((path) => ({ path: `${SRC}/${path}`, text: "" }))
    assert.deepStrictEqual(idleRules(webLayersJudged(tree, {})), [])

    const [message, ...others] = idleRules(
      webLayersJudged(
        tree.filter((one) => !one.path.includes("/pages/")),
        {},
      ),
    )
    assert.deepStrictEqual(others, [])
    assert.match(
      message ?? "",
      /^the layers of the web, pages\/ of a feature \(packages\/core\/src\/web\/features\/\*\/pages\): judged nothing/,
    )

    const shellOnly = tree.filter((one) => !one.path.startsWith(`${FEATURES}/`))
    assert.strictEqual(idleRules(webLayersJudged(shellOnly)).length, 4)
    assert.strictEqual(idleRules(webLayersJudged(shellOnly, {})).length, 5)
    assert.strictEqual(idleRules(webLayersJudged(tree)).length, 1)
    assert.match(
      idleRules(
        webLayersJudged(
          tree.filter((one) => !one.path.includes("/plugins/")),
          {},
        ),
      )[0] ?? "",
      /where plugin code is loaded \(packages\/core\/src\/web\/plugins\): judged nothing/,
    )
  })

  it("a model that imports React, an atom or a component", () => {
    for (const specifier of [
      "react",
      "@effect/atom-react",
      "effect/reactivity",
      "@daive/sdk/ui",
      "@daive/sdk/ui/content",
      "@daive/sdk/web",
      "@daive/sdk/i18n/react",
    ]) {
      assert.match(
        check({ "features/sessions/model/a.ts": `import { x } from "${specifier}"` })[0] ?? "",
        /a model is pure/,
        specifier,
      )
    }
  })

  it("a model with JSX, or one that imports its data", () => {
    assert.match(
      check({ "features/sessions/model/a.tsx": `export const a = 1` })[0] ?? "",
      /no .tsx/,
    )
    assert.match(
      check({ "features/sessions/model/a.ts": `import { x } from "../data/atoms.ts"` })[0] ?? "",
      /its own model only/,
    )
  })

  it("accepts a model of data, with the feature's messages", () => {
    assert.deepStrictEqual(
      check({
        "features/sessions/model/a.ts": `import { b } from "./b.ts"\nimport { m } from "../messages.ts"\nimport { Schema } from "effect"`,
        "features/sessions/model/b.ts": `export const b = 1`,
      }),
      [],
    )
  })

  it("a layer that reaches up", () => {
    assert.match(
      check({ "features/sessions/data/a.ts": `import { C } from "../components/C.tsx"` })[0] ?? "",
      /data\/ may not import components\//,
    )
    assert.match(
      check({ "features/sessions/components/C.tsx": `import { P } from "../pages/P.tsx"` })[0] ??
        "",
      /components\/ may not import pages\//,
    )
    assert.deepStrictEqual(
      check({
        "features/sessions/pages/P.tsx": `import { C } from "../components/C.tsx"\nimport { m } from "../messages.ts"`,
      }),
      [],
    )
  })

  it("a feature that reaches into another feature, or into the shell", () => {
    assert.match(
      check({ "features/sessions/pages/P.tsx": `import { x } from "../../runs/model/a.ts"` })[0] ??
        "",
      /through features\/runs\/index\.ts/,
    )
    assert.deepStrictEqual(
      check({ "features/sessions/pages/P.tsx": `import { x } from "../../runs/index.ts"` }),
      [],
    )
    assert.match(
      check({
        "features/sessions/pages/P.tsx": `import { x } from "../../../shell/sidebar.ts"`,
      })[0] ?? "",
      /does not import the shell/,
    )
  })

  it("the shell that reaches into a feature", () => {
    assert.match(
      check({
        "router/routes.ts": `import { x } from "../features/sessions/pages/P.tsx"`,
      })[0] ?? "",
      /through its index\.ts and registries/,
    )
    assert.deepStrictEqual(
      check({
        "router/routes.ts": `import { routes } from "../features/sessions/routes.ts"\nimport { f } from "../features/sessions/index.ts"`,
      }),
      [],
    )
  })

  it("plugin code loaded outside plugins/, or by a pattern", () => {
    const built = `import { plugins } from "virtual:daive/plugins"`
    assert.match(check({ "router/a.ts": built })[0] ?? "", /web\/plugins\/ only/)
    assert.match(check({ "features/sessions/data/a.ts": built })[0] ?? "", /web\/plugins\/ only/)
    assert.deepStrictEqual(check({ "plugins/PluginsProvider.tsx": built }), [])
    const glob = `const a = import.meta.glob("../../../../examples/*/plugins/*/src/web/index.tsx")`
    assert.match(
      check({ "plugins/PluginsProvider.tsx": glob })[0] ?? "",
      /no file is loaded by a pattern/,
    )
  })
})
