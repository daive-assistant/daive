import { assert, describe, it } from "@effect/vitest"
import { idleRules } from "./idle.ts"
import {
  EXCLUSIVES,
  importsJudged,
  importTopsJudged,
  importViolations,
  RULES,
  SDK_ENTRIES,
  scannedFolders,
  show,
} from "./imports.rules.ts"
import { packageJsonOf, realWorld, type World, workspaceTops } from "./layout.ts"
import { type Source, sourcesOf } from "./scan.ts"

describe("imports of the repository", () => {
  const sources = sourcesOf(...scannedFolders())

  it("reads the sources (a green test over no file would prove nothing)", () => {
    assert.isAbove(sources.length, 20)
  })

  it("reads a project's config and its plugins, and nothing else of it", () => {
    assert.deepStrictEqual(
      sources
        .map(({ path }) => path)
        .filter(
          (path) =>
            path.startsWith("examples/hello/") && !path.startsWith("examples/hello/plugins/"),
        ),
      ["examples/hello/daive.config.ts"],
    )
    assert.isTrue(sources.some(({ path }) => path.startsWith("examples/hello/plugins/hello/src/")))
  })

  it("obey the table of who may import whom", () => {
    assert.deepStrictEqual(show(importViolations(sources, realWorld)), [])
  })

  it("judge something with every rule and every exclusive (idle.ts)", () => {
    assert.deepStrictEqual(idleRules(importsJudged(sources, realWorld)), [])
  })

  it("read sources under every top of the workspace (idle.ts)", () => {
    assert.isAbove(workspaceTops().length, 0)
    assert.deepStrictEqual(idleRules(importTopsJudged(workspaceTops())), [])
  })

  it("fail on a top the workspace gains, until the list of folders reads it", () => {
    const [message, ...others] = idleRules(importTopsJudged([...workspaceTops(), "tools"]))
    assert.deepStrictEqual(others, [])
    assert.match(message ?? "", /^who may import whom: the workspace's tools\/: judged nothing/)
  })

  it("know the SDK by the entries it exports, and no root entry", () => {
    const exports = packageJsonOf("packages/sdk")?.exports
    const entries = typeof exports === "object" && exports !== null ? exports : {}
    assert.deepStrictEqual(
      entries,
      Object.fromEntries(Object.entries(SDK_ENTRIES).map(([key, file]) => [key, `./${file}`])),
      "packages/sdk/package.json, its exports",
    )
    assert.isFalse("." in entries)
  })
})

/** The rules, tried on a made-up tree: each says no where the design says no. */
describe("the import rules reject", () => {
  const folder = (path: string, text: string): Source => ({ path, text })
  const empty: World = {
    exists: () => false,
    pluginDependencies: () => [],
    packageDependencies: () => new Set(),
  }
  const run = (world: World, ...sources: ReadonlyArray<Source>) =>
    importViolations(sources, world).map((v) => v.message)
  const PLUGIN = "examples/demo/plugins/demo"

  it("a plugin importing the core or the sandbox, where it lies", () => {
    for (const at of ["plugins/demo", PLUGIN]) {
      for (const specifier of ["@daive/core", "@daive/core/composition", "@daive/sandbox/main"]) {
        const [message] = run(
          empty,
          folder(`${at}/src/server/index.ts`, `import { x } from "${specifier}"`),
        )
        assert.isDefined(message, `${at}: ${specifier}`)
      }
    }
    const [web] = run(
      empty,
      folder(`${PLUGIN}/src/web/index.tsx`, `import { x } from "@daive/core"`),
    )
    assert.match(web ?? "", /plugin, web may not import @daive\/core/)
  })

  it("a plugin taking the core through its own package.json", () => {
    const world: World = {
      ...empty,
      packageDependencies: () => new Set(["@daive/core", "@daive/sandbox", "@daive/sdk", "yaml"]),
    }
    const server = (specifier: string) =>
      run(world, folder(`${PLUGIN}/src/server/a.ts`, `import { x } from "${specifier}"`))
    assert.deepStrictEqual(server("yaml"), [])
    assert.match(server("@daive/core")[0] ?? "", /may not import @daive\/core/)
    assert.match(server("@daive/sandbox/testing")[0] ?? "", /may not import @daive\/sandbox/)
    assert.match(server("@daive/sdk/ui")[0] ?? "", /may not import @daive\/sdk\/ui/)
  })

  it("a plugin's sandbox entry taking anything but the SDK, effect, node and its own files", () => {
    const entry = (specifier: string) =>
      run(empty, folder(`${PLUGIN}/src/sandbox/index.ts`, `import { x } from "${specifier}"`))
    for (const allowed of [
      "@daive/sdk/sandbox",
      "@daive/sdk/contracts",
      "@daive/sdk/i18n",
      "effect",
      "node:path",
      "../shared/model.ts",
      "../messages.ts",
      "./world.ts",
    ]) {
      assert.deepStrictEqual(entry(allowed), [], allowed)
    }
    assert.match(entry("@daive/core")[0] ?? "", /plugin, sandbox may not import @daive\/core/)
    assert.match(entry("@daive/sandbox/main")[0] ?? "", /may not import @daive\/sandbox\/main/)
    assert.match(
      entry("@daive/sdk/server")[0] ?? "",
      /plugin, sandbox may not import @daive\/sdk\/server/,
    )
    assert.match(entry("../server/index.ts")[0] ?? "", /may not import src\/server\/index\.ts/)
    assert.match(entry("react")[0] ?? "", /plugin, sandbox may not import react/)
  })

  it("a plugin's runtime taking anything but node and its own folder, and its sides taking it", () => {
    for (const at of ["plugins/demo", PLUGIN]) {
      const runtime = (specifier: string) =>
        run(empty, folder(`${at}/src/runtime/core.ts`, `import { x } from "${specifier}"`))
      for (const allowed of ["node:child_process", "node:net", "./index.ts"]) {
        assert.deepStrictEqual(runtime(allowed), [], `${at}: ${allowed}`)
      }
      for (const refused of [
        "effect",
        "@daive/sdk/server",
        "@daive/sdk/contracts",
        "@daive/core",
        "../server/index.ts",
        "../shared/model.ts",
        "../messages.ts",
      ]) {
        assert.match(
          runtime(refused)[0] ?? "",
          /plugin, runtime may not import/,
          `${at}: ${refused}`,
        )
      }
      // Not even a plugin it declares.
      const declaring: World = { ...empty, pluginDependencies: () => ["other"] }
      assert.match(
        run(
          declaring,
          folder(`${at}/src/runtime/core.ts`, `import { x } from "@daive/plugin-other/shared"`),
        )[0] ?? "",
        /plugin, runtime may not import @daive\/plugin-other\/shared/,
      )
      // A type is an import all the same: the runtime declares what it uses.
      assert.match(
        run(
          empty,
          folder(`${at}/src/runtime/core.ts`, `import type { Effect } from "effect"`),
        )[0] ?? "",
        /plugin, runtime may not import effect/,
      )
      for (const side of [
        "server/index.ts",
        "web/index.tsx",
        "shared/index.ts",
        "sandbox/index.ts",
      ]) {
        assert.match(
          run(empty, folder(`${at}/src/${side}`, `import { x } from "../runtime/core.ts"`))[0] ??
            "",
          /may not import src\/runtime\/core\.ts/,
          `${at}: ${side}`,
        )
      }
      // Nor another plugin's, by its package.
      assert.isDefined(
        run(
          empty,
          folder(`${at}/src/server/a.ts`, `import { x } from "@daive/plugin-other/runtime"`),
        )[0],
      )
    }
  })

  it("the sandbox's Devtools taking the server's code, and the sandbox's server React", () => {
    const devtools = (specifier: string) =>
      run(
        empty,
        folder("packages/sandbox/src/web/components/a.tsx", `import { x } from "${specifier}"`),
      )
    for (const allowed of [
      "react",
      "@daive/sdk/ui",
      "@daive/sdk/web",
      "lucide-react",
      "../model/panel.ts",
    ]) {
      assert.deepStrictEqual(devtools(allowed), [], allowed)
    }
    assert.match(devtools("@daive/core/composition")[0] ?? "", /is for @daive\/sandbox alone/)
    assert.match(
      devtools("@daive/core")[0] ?? "",
      /sandbox, its Devtools may not import @daive\/core/,
    )
    assert.match(devtools("node:fs")[0] ?? "", /sandbox, its Devtools may not import node:fs/)
    assert.match(
      devtools("../../server/SandboxApp.ts")[0] ?? "",
      /sandbox, its Devtools may not import src\/server\/SandboxApp\.ts/,
    )
    assert.match(
      run(
        empty,
        folder("packages/sandbox/src/server/a.ts", `import { useState } from "react"`),
      )[0] ?? "",
      /sandbox may not import react/,
    )
  })

  it("a plugin's tests taking anything but the sandbox's harness", () => {
    const test = (specifier: string) =>
      run(empty, folder(`${PLUGIN}/test/a.test.ts`, `import { x } from "${specifier}"`))
    assert.deepStrictEqual(test("@daive/sandbox/testing"), [])
    assert.deepStrictEqual(test("@effect/vitest"), [])
    assert.match(test("@daive/core/testing")[0] ?? "", /may not import @daive\/core\/testing/)
    assert.match(test("@daive/sandbox/main")[0] ?? "", /may not import @daive\/sandbox\/main/)
  })

  it("a plugin's tests mounting its components, and its other sides gaining nothing", () => {
    const mounting = [
      "react",
      "react-dom/client",
      "happy-dom",
      "@effect/atom-react",
      "lucide-react",
      "@daive/sdk/ui",
      "@daive/sdk/web",
    ]
    const at = (path: string, specifier: string) =>
      run(empty, folder(`${PLUGIN}/${path}`, `import { x } from "${specifier}"`))
    for (const specifier of mounting) {
      assert.deepStrictEqual(at("test/renders.test.tsx", specifier), [], specifier)
      assert.deepStrictEqual(at("src/web/components/Tile.test.tsx", specifier), [], specifier)
    }
    assert.match(
      at("test/renders.test.tsx", "react-dom/server")[0] ?? "",
      /plugin, tests may not import react-dom\/server/,
    )
    assert.match(
      at("src/web/components/Tile.test.tsx", "../../server/index.ts")[0] ?? "",
      /may not import src\/server\/index\.ts/,
    )
    assert.match(
      at("src/web/components/Tile.tsx", "react-dom/client")[0] ?? "",
      /plugin, web may not import react-dom\/client/,
    )
    for (const side of ["src/server/a.ts", "src/shared/a.ts"]) {
      for (const specifier of ["react", "react-dom/client", "happy-dom"]) {
        assert.isDefined(at(side, specifier)[0], `${side}: ${specifier}`)
      }
    }
  })

  it("a plugin importing another plugin it does not declare", () => {
    const [message] = run(
      empty,
      folder(`${PLUGIN}/src/web/index.tsx`, `import type { X } from "@daive/plugin-other/web"`),
    )
    assert.match(message ?? "", /not in the dependencies of demo/)
  })

  it("a plugin importing a plugin it declares, on the wrong side", () => {
    const world: World = { ...empty, pluginDependencies: () => ["other"] }
    assert.deepStrictEqual(
      run(
        world,
        folder(`${PLUGIN}/src/web/index.tsx`, `import { x } from "@daive/plugin-other/web"`),
      ),
      [],
    )
    const [message] = run(
      world,
      folder(`${PLUGIN}/src/web/index.tsx`, `import { x } from "@daive/plugin-other/server"`),
    )
    assert.match(message ?? "", /may not import/)
  })

  it("the web side of a plugin importing its server side, or the server side its web", () => {
    assert.match(
      run(
        empty,
        folder(`${PLUGIN}/src/web/index.tsx`, `import { x } from "../server/index.ts"`),
      )[0] ?? "",
      /may not import src\/server\/index\.ts/,
    )
    assert.match(
      run(
        empty,
        folder(`${PLUGIN}/src/server/index.ts`, `import { x } from "@daive/sdk/web"`),
      )[0] ?? "",
      /plugin, server may not import @daive\/sdk\/web/,
    )
    assert.match(
      run(empty, folder(`${PLUGIN}/src/server/index.ts`, `import { useState } from "react"`))[0] ??
        "",
      /plugin, server may not import react/,
    )
  })

  it("the SDK importing the core or the sandbox", () => {
    for (const part of ["contracts", "i18n", "ui", "server", "web"]) {
      for (const specifier of [
        "@daive/core",
        "@daive/core/composition",
        "@daive/sandbox/testing",
      ]) {
        assert.isDefined(
          run(
            empty,
            folder(`packages/sdk/src/${part}/a.ts`, `import { x } from "${specifier}"`),
          )[0],
          `${part}: ${specifier}`,
        )
      }
    }
    assert.match(
      run(
        empty,
        folder("packages/sdk/src/web/a.ts", `import { x } from "../../../core/src/index.ts"`),
      )[0] ?? "",
      /leaves the package packages\/sdk/,
    )
  })

  it("a part of the SDK reaching into another past its entry", () => {
    const web = (specifier: string) =>
      run(empty, folder("packages/sdk/src/web/a.ts", `import { x } from "${specifier}"`))
    assert.deepStrictEqual(web("../ui/index.ts"), [])
    assert.deepStrictEqual(web("@daive/sdk/ui"), [])
    assert.match(web("../ui/layout/Card.tsx")[0] ?? "", /sdk\/web may not import src\/ui\/layout/)
    assert.match(
      run(
        empty,
        folder("packages/sdk/src/contracts/a.ts", `import { x } from "../i18n/Text.ts"`),
      )[0] ?? "",
      /sdk\/contracts may not import src\/i18n\/Text\.ts/,
    )
    assert.match(
      run(
        empty,
        folder("packages/sdk/src/server/a.ts", `import { x } from "../web/index.ts"`),
      )[0] ?? "",
      /sdk\/server may not import src\/web\/index\.ts/,
    )
  })

  it("the core's web importing its server, and its server the web", () => {
    assert.match(
      run(
        empty,
        folder("packages/core/src/web/shell/a.ts", `import { x } from "../../server/app/index.ts"`),
      )[0] ?? "",
      /core\/web may not import src\/server\/app\/index\.ts/,
    )
    assert.match(
      run(
        empty,
        folder("packages/core/src/server/app/a.ts", `import { x } from "../../web/catalogs.ts"`),
      )[0] ?? "",
      /core\/server may not import src\/web\/catalogs\.ts/,
    )
    assert.match(
      run(
        empty,
        folder("packages/core/src/web/a.ts", `import { x } from "@daive/sdk/server"`),
      )[0] ?? "",
      /core\/web may not import @daive\/sdk\/server/,
    )
  })

  it("the command or the build importing the server", () => {
    assert.match(
      run(
        empty,
        folder("packages/core/src/cli/a.ts", `import { x } from "../server/main.ts"`),
      )[0] ?? "",
      /core\/cli may not import src\/server\/main\.ts/,
    )
    assert.match(
      run(
        empty,
        folder("packages/core/src/vite/a.ts", `import { x } from "../web/shell/sidebar.ts"`),
      )[0] ?? "",
      /core\/vite may not import src\/web/,
    )
  })

  it("the composition of the core anywhere but in the sandbox", () => {
    const composed = `import { isolatedApp } from "@daive/core/composition"`
    assert.deepStrictEqual(run(empty, folder("packages/sandbox/src/main.ts", composed)), [])
    assert.match(
      run(empty, folder("packages/core/src/web/a.ts", composed))[0] ?? "",
      /is for @daive\/sandbox alone/,
    )
    assert.match(
      run(empty, folder(`${PLUGIN}/src/server/a.ts`, composed))[0] ?? "",
      /is for @daive\/sandbox alone/,
    )
  })

  it("the Agent SDK anywhere but in its adapter, and zod anywhere but in its one file", () => {
    const ADAPTERS = "packages/core/src/server/sessions/adapters"
    const sdk = `import { query } from "@anthropic-ai/claude-agent-sdk"`
    const zod = `import { z } from "zod"`
    assert.deepStrictEqual(run(empty, folder(`${ADAPTERS}/ClaudeCodeSdk.ts`, sdk)), [])
    assert.deepStrictEqual(run(empty, folder(`${ADAPTERS}/zodShape.ts`, zod)), [])
    // Its translation reads the SDK's types alone, which Node erases: never the SDK itself.
    const types = `import type { SDKMessage } from "@anthropic-ai/claude-agent-sdk"`
    assert.deepStrictEqual(run(empty, folder(`${ADAPTERS}/sdkTranslation.ts`, types)), [])
    assert.match(
      run(empty, folder(`${ADAPTERS}/sdkTranslation.ts`, sdk))[0] ?? "",
      /reaches Claude Code in one adapter/,
    )
    assert.match(
      run(empty, folder(`${ADAPTERS}/scripted/engine.ts`, types))[0] ?? "",
      /reaches Claude Code in one adapter/,
    )
    for (const path of [
      `${ADAPTERS}/scripted/engine.ts`,
      `${ADAPTERS}/zodShape.ts`,
      "packages/core/src/server/app/makeApp.ts",
      "packages/sandbox/src/main.ts",
    ]) {
      assert.match(
        run(empty, folder(path, sdk))[0] ?? "",
        /reaches Claude Code in one adapter/,
        path,
      )
    }
    for (const path of [`${ADAPTERS}/ClaudeCodeSdk.ts`, "packages/core/src/server/app/a.ts"]) {
      assert.match(run(empty, folder(path, zod))[0] ?? "", /zod shapes the parameters/, path)
    }
    // A plugin that depends on the SDK itself is refused it all the same.
    const depends: World = {
      ...empty,
      packageDependencies: () => new Set(["@anthropic-ai/claude-agent-sdk", "zod"]),
    }
    assert.isTrue(
      run(depends, folder(`${PLUGIN}/src/server/a.ts`, sdk)).some((message) =>
        /reaches Claude Code in one adapter/.test(message),
      ),
    )
    assert.isTrue(
      run(depends, folder(`${PLUGIN}/src/server/a.ts`, zod)).some((message) =>
        /zod shapes the parameters/.test(message),
      ),
    )
    // A test reads the adapter's pure functions, never the SDK itself.
    assert.isAbove(run(empty, folder("packages/core/test/server/a.test.ts", sdk)).length, 0)
  })

  it("node:sqlite anywhere but in the store's adapter, a dynamic import too", () => {
    const sqlite = `import { DatabaseSync } from "node:sqlite"`
    const dynamic = `const sqlite = await import("node:sqlite")`
    const adapter = "packages/core/src/server/store/adapters/NodeSqlite.ts"
    assert.deepStrictEqual(run(empty, folder(adapter, sqlite)), [])
    assert.deepStrictEqual(run(empty, folder(adapter, dynamic)), [])
    for (const path of [
      "packages/core/src/server/store/application/Stores.ts",
      "packages/core/src/server/sessions/application/a.ts",
      `${PLUGIN}/src/server/a.ts`,
    ]) {
      for (const code of [sqlite, dynamic]) {
        assert.isTrue(
          run(empty, folder(path, code)).some((message) =>
            /store's cache, in one file/.test(message),
          ),
          path,
        )
      }
    }
  })

  it("a relative import that leaves its package", () => {
    const [message] = run(
      empty,
      folder("packages/core/src/web/a.ts", `import { x } from "../../../sdk/src/web/index.ts"`),
    )
    assert.match(message ?? "", /leaves the package packages\/core/)
  })

  it("a relative import without its extension", () => {
    const [message] = run(empty, folder("packages/core/src/web/a.ts", `import { x } from "./b"`))
    assert.match(message ?? "", /with its extension/)
  })

  it("a package of the old layout, which no longer exists", () => {
    for (const specifier of [
      "@daive/contracts",
      "@daive/i18n",
      "@daive/components",
      "@daive/sdk",
    ]) {
      assert.match(
        run(empty, folder("packages/core/src/web/a.ts", `import { x } from "${specifier}"`))[0] ??
          "",
        /may not import/,
        specifier,
      )
    }
  })

  it("a part of the SDK that imports React where it must not", () => {
    const [message] = run(
      empty,
      folder("packages/sdk/src/contracts/a.ts", `import { useState } from "react"`),
    )
    assert.match(message ?? "", /sdk\/contracts may not import react/)
  })

  it("the core's harness reached past the sandbox's, and the site importing the workspace", () => {
    const harness = `export { TestApp } from "@daive/core/testing"`
    assert.deepStrictEqual(run(empty, folder("packages/sandbox/src/testing/index.ts", harness)), [])
    assert.match(
      run(empty, folder("packages/sandbox/src/main.ts", harness))[0] ?? "",
      /handed on by @daive\/sandbox\/testing alone/,
    )
    assert.match(
      run(empty, folder(`${PLUGIN}/test/a.test.ts`, harness))[0] ?? "",
      /plugin, tests may not import @daive\/core\/testing/,
    )
    assert.deepStrictEqual(
      run(empty, folder("website/src/content.config.ts", `import { x } from "astro:content"`)),
      [],
    )
    assert.match(
      run(empty, folder("website/src/site.ts", `import { x } from "@daive/sdk/contracts"`))[0] ??
        "",
      /the site may not import @daive\/sdk\/contracts/,
    )
  })

  it("a project's config importing a plugin, a file of its own or the core's code", () => {
    const config = (text: string) => run(empty, folder("examples/demo/daive.config.ts", text))
    assert.deepStrictEqual(config(`import { defineConfig } from "@daive/core"`), [])
    assert.match(
      config(`import todo from "@daive/plugin-todo/server"`)[0] ?? "",
      /project, its config may not import @daive\/plugin-todo\/server/,
    )
    assert.match(
      config(`import { plugins } from "./plugins.ts"`)[0] ?? "",
      /project, its config may not import plugins\.ts/,
    )
    assert.match(
      config(`import { TestApp } from "@daive/sandbox/testing"`)[0] ?? "",
      /may not import @daive\/sandbox\/testing/,
    )
    assert.match(
      config(`import { loadProject } from "../../packages/core/src/project/index.ts"`)[0] ?? "",
      /leaves the package examples\/demo/,
    )
  })

  it("a file no rule covers", () => {
    const [message] = run(empty, folder("packages/mystery/src/a.ts", `export const a = 1`))
    assert.match(message ?? "", /no rule covers/)
    const [elsewhere] = run(empty, folder(`${PLUGIN}/src/worker/a.ts`, `export const a = 1`))
    assert.match(elsewhere ?? "", /no rule covers/)
  })

  // A file a glob matches: "{plugins/*,examples/*/plugins/*}/src/web/**" gives
  // "examples/demo/plugins/demo/src/web/a.ts".
  const sample = (glob: string) =>
    glob
      .replace(/\{[^,}]*,([^}]*)\}/, "$1")
      .replace("**", "a.ts")
      .replaceAll("*", "demo")
  // A tree where every rule and every exclusive has a file to judge, but the rules said absent.
  const everywhere = [
    ...RULES.flatMap((rule) => (rule.absent === undefined ? [rule.files] : [])),
    ...EXCLUSIVES.flatMap((exclusive) => [
      ...exclusive.only.flatMap((only) => (typeof only === "string" ? [only] : [])),
      ...(exclusive.typesOnly ?? []),
    ]),
  ].map((glob) => folder(sample(glob), ""))
  const idle = (world: World, sources: ReadonlyArray<Source>) =>
    idleRules(importsJudged(sources, world))

  it("a rule over a folder that does not exist", () => {
    assert.deepStrictEqual(idle(empty, everywhere), [])
    // The harness, moved out of the core's sources.
    const moved = everywhere.map((source) => ({
      ...source,
      path: source.path.replace(/^packages\/core\/src\/testing\//, "packages/core/testing/"),
    }))
    const [rule, ...others] = idle(empty, moved)
    assert.deepStrictEqual(others, [])
    assert.match(
      rule ?? "",
      /^the import rule "core\/testing" \(packages\/core\/src\/testing\/\*\*\): judged nothing/,
    )
  })

  it("a rule whose files a rule above it takes", () => {
    const shadowed = {
      name: "sdk/contracts, again",
      files: "packages/sdk/src/contracts/*.ts",
      allow: [],
    }
    const messages = idleRules(importsJudged(everywhere, empty, [...RULES, shadowed], []))
    assert.strictEqual(messages.length, 1)
    assert.match(messages[0] ?? "", /^the import rule "sdk\/contracts, again" .*judged nothing/)
  })

  it("an exclusive kept for a place that is gone", () => {
    const withoutSandbox = idle(
      empty,
      everywhere.filter((source) => !source.path.startsWith("packages/sandbox/")),
    )
    assert.isTrue(
      withoutSandbox.some((message) =>
        /^the exclusive import "@daive\/core\/composition .*", kept for packages\/sandbox\/src\/server\/\*\*: judged nothing/.test(
          message,
        ),
      ),
    )
  })

  it("a rule said absent once a file is its own", () => {
    const [message, ...others] = idle(empty, [...everywhere, folder(`${PLUGIN}/src/rpcs.ts`, "")])
    assert.deepStrictEqual(others, [])
    assert.match(
      message ?? "",
      /^the import rule "plugin, another file at the root of src" .*said absent \(.+\) but judged 1/,
    )
  })

  it("a retired rule that still judges, and one not retired yet that has no file", () => {
    const retired = {
      name: "the old place",
      files: "packages/old/src/**",
      allow: [],
      retiredBy: "packages/new/package.json",
    }
    const world: World = { ...empty, exists: (path) => path === retired.retiredBy }
    const judged = (sources: ReadonlyArray<Source>) =>
      idleRules(importsJudged(sources, world, [retired], []))
    assert.deepStrictEqual(judged([]), [])
    assert.match(
      judged([folder("packages/old/src/a.ts", "")])[0] ?? "",
      /said absent \(retired by packages\/new\/package\.json\) but judged 1/,
    )
    assert.match(
      idleRules(importsJudged([], empty, [retired], []))[0] ?? "",
      /"the old place".*judged nothing/,
    )
  })

  it("a word in a comment or a string is not an import", () => {
    assert.deepStrictEqual(
      run(
        empty,
        folder(
          "packages/sdk/src/contracts/a.ts",
          `// import { x } from "react"\nexport const a = 'import x from "react"'\n`,
        ),
      ),
      [],
    )
  })
})
