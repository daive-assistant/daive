import { assert, describe, it } from "@effect/vitest"
import { ENTRIES, SANDBOX_DEVTOOLS } from "../../packages/core/src/cli/commands.ts"
import { idleRules } from "./idle.ts"
import {
  LICENSE,
  type Manifest,
  manifestsJudged,
  manifestViolations,
  mirrorOf,
  missingExports,
  NODE,
  PLUGIN_FILES,
  PREPACK,
  PUBLISHED,
  publishedOf,
  REPOSITORY,
  REQUIRED_EXPORTS,
  targetsOf,
  workspaceManifests,
} from "./manifests.rules.ts"

describe("the packages of the workspace", () => {
  const manifests = workspaceManifests()

  it("are read, the root and every plugin included", () => {
    const folders = manifests.map(({ folder }) => folder)
    assert.includeMembers(folders, [
      ".",
      "packages/sdk",
      "examples/hello",
      "examples/hello/plugins/hello",
    ])
  })

  it("name among the published packages folders that are packages (idle.ts)", () => {
    assert.deepStrictEqual(idleRules(manifestsJudged(manifests)), [])
  })

  it("are private, but the published ones, which say their license, their Node and one version", () => {
    assert.deepStrictEqual(manifestViolations(manifests), [])
  })

  it("that are published are built, as the manifests know it", () => {
    for (const folder of PUBLISHED) {
      assert.isTrue(manifests.find((one) => one.folder === folder)?.built, folder)
    }
    assert.isTrue(manifests.find((one) => one.folder === "examples/hello/plugins/hello")?.plugin)
    assert.isTrue(manifests.find((one) => one.folder === "plugins/gitlab")?.plugin)
  })
})

describe("the entries the workspace reaches a package by", () => {
  const manifests = workspaceManifests()

  it("are exported", () => {
    assert.deepStrictEqual(missingExports(manifests), [])
  })

  it("hold the sandbox's entry and Devtools, as the command names them", () => {
    for (const specifier of [ENTRIES.sandbox, SANDBOX_DEVTOOLS]) {
      const entry = specifier.replace(/^@daive\/sandbox/, ".")
      assert.include(REQUIRED_EXPORTS["packages/sandbox"] ?? [], entry, specifier)
    }
  })

  it("say what a package does not export", () => {
    assert.deepStrictEqual(
      missingExports(
        [
          {
            folder: "packages/demo",
            json: { exports: { "./a": "./src/a.ts" } },
            built: false,
            plugin: false,
          },
        ],
        {
          "packages/demo": ["./a", "./web"],
          "packages/gone": ["./main"],
        },
      ),
      ["packages/demo: does not export ./web", "packages/gone: is not a package of the workspace"],
    )
  })
})

describe("targetsOf", () => {
  it("reads a target, a map of them, and the conditions of one", () => {
    assert.deepStrictEqual(targetsOf("./src/index.ts"), [[".", "./src/index.ts"]])
    assert.deepStrictEqual(
      targetsOf({ "./a": "./src/a.ts", "./b": { import: "./src/b.ts", default: "./src/b.js" } }),
      [
        ["./a", "./src/a.ts"],
        ["./b", "./src/b.ts"],
        ["./b", "./src/b.js"],
      ],
    )
    assert.deepStrictEqual(targetsOf(undefined), [])
  })
})

describe("the published form", () => {
  it("of a target of src is its JavaScript in dist; a stylesheet keeps its name", () => {
    assert.strictEqual(publishedOf("./src/server/index.ts"), "./dist/server/index.js")
    assert.strictEqual(publishedOf("./src/i18n/react.tsx"), "./dist/i18n/react.js")
    assert.strictEqual(publishedOf("./src/ui/theme.css"), "./dist/ui/theme.css")
    assert.strictEqual(publishedOf("./bin/daive.js"), null)
  })

  it("of a map of targets is its mirror, or nothing when one is outside src", () => {
    assert.deepStrictEqual(mirrorOf({ ".": "./src/index.ts", "./web": "./src/web/index.tsx" }), {
      ".": "./dist/index.js",
      "./web": "./dist/web/index.js",
    })
    assert.isNull(mirrorOf({ ".": "./src/index.ts", "./x": "./x.js" }))
  })
})

describe("the manifest rules reject", () => {
  const good = (over: Record<string, unknown> = {}, folder = "packages/demo"): Manifest => ({
    folder,
    built: true,
    plugin: false,
    json: {
      name: "@daive/demo",
      version: "1.0.0",
      license: LICENSE,
      repository: { type: "git", url: REPOSITORY, directory: folder },
      engines: { node: NODE },
      exports: { "./a": "./src/a.ts" },
      files: ["dist"],
      scripts: { prepack: PREPACK },
      publishConfig: { access: "public", exports: { "./a": "./dist/a.js" } },
      dependencies: { effect: "catalog:", "@daive/other": "workspace:*" },
      ...over,
    },
  })
  const check = (...manifests: ReadonlyArray<Manifest>) =>
    manifestViolations(manifests, ["packages/demo"], () => true, {})
  /** As `check`, for a package said to publish its `src/web` as sources. */
  const withSources = (manifest: Manifest) =>
    manifestViolations([manifest], ["packages/demo"], () => true, {
      "packages/demo": { "src/web": "compiled by the project" },
    })

  it("nothing of a manifest that says it all", () => {
    assert.deepStrictEqual(check(good()), [])
  })

  it("a package that lost private without being named, and a named one that is private", () => {
    const other = good({}, "examples/demo/plugins/other")
    assert.match(check(good(), other)[0] ?? "", /^examples\/demo\/plugins\/other: is not private/)
    assert.match(
      check(good(), { folder: ".", json: { name: "root" }, built: false, plugin: false })[0] ?? "",
      /^\.: is not private/,
    )
    assert.match(check(good({ private: true }))[0] ?? "", /is private/)
    assert.deepStrictEqual(check(good(), { ...other, json: { private: true } }), [])
  })

  it("no place for its sources or another package's, no public access, no README", () => {
    const elsewhere = { type: "git", url: REPOSITORY, directory: "packages/other" }
    assert.match(check(good({ repository: undefined }))[0] ?? "", /says where its sources are/)
    assert.match(check(good({ repository: elsewhere }))[0] ?? "", /"directory" packages\/demo/)
    assert.match(
      check(good({ publishConfig: { exports: { "./a": "./dist/a.js" } } }))[0] ?? "",
      /publishes as public/,
    )
    const withoutReadme = (path: string) => !path.endsWith("README.md")
    assert.match(
      manifestViolations([good()], ["packages/demo"], withoutReadme, {})[0] ?? "",
      /has a README\.md/,
    )
  })

  it("another Node, another license or none, two versions", () => {
    assert.match(check(good({ engines: { node: ">=20" } }))[0] ?? "", /asks for Node >=22\.18/)
    assert.match(check(good({ license: undefined }))[0] ?? "", /names its license, MIT/)
    assert.match(check(good({ license: "ISC" }))[0] ?? "", /names its license, MIT/)
    const second = good({ name: "@daive/two", version: "0.1.0" }, "packages/two")
    assert.deepStrictEqual(
      manifestViolations([good(), second], ["packages/demo", "packages/two"], () => true),
      ["the published packages share one version, not 0.1.0, 1.0.0"],
    )
  })

  it("a dependency a registry cannot give: a link, or a package that is not published", () => {
    assert.match(
      check(good({ dependencies: { left: "link:../left" } }))[0] ?? "",
      /left is not something a registry gives/,
    )
    const kept = {
      folder: "examples/kept",
      json: { name: "@daive/kept", private: true },
      built: false,
      plugin: false,
    }
    assert.match(
      check(good({ peerDependencies: { "@daive/kept": "workspace:^" } }), kept)[0] ?? "",
      /peerDependencies: @daive\/kept is not published \(examples\/kept\)/,
    )
  })

  it("an entry or a command whose file is not there, private or not", () => {
    const missing = (path: string) => path !== "packages/demo/src/gone.ts"
    assert.deepStrictEqual(
      manifestViolations(
        [
          good({
            exports: { "./a": "./src/a.ts", "./gone": "./src/gone.ts" },
            publishConfig: {
              access: "public",
              exports: { "./a": "./dist/a.js", "./gone": "./dist/gone.js" },
            },
          }),
        ],
        ["packages/demo"],
        missing,
      ),
      ['packages/demo: "exports" names ./gone → ./src/gone.ts, which is not there'],
    )
    assert.match(
      manifestViolations(
        [good({ private: true, bin: { demo: "./src/gone.ts" }, exports: undefined })],
        [],
        missing,
      )[0] ?? "",
      /"bin" names demo → \.\/src\/gone\.ts/,
    )
  })

  it("a published package that is not built, or whose files are not its build", () => {
    assert.match(
      check({ ...good(), built: false })[0] ?? "",
      /is not built \(tsconfig\.build\.json\)/,
    )
    assert.deepStrictEqual(check(good({ files: ["src"] })), [
      'packages/demo: publishes its "dist" ("files")',
      'packages/demo: "files": src is neither "dist", nor sources it is said to publish, nor what a plugin is read by',
    ])
  })

  it("nothing of sources a package is said to publish, and what it leaves out of them", () => {
    assert.deepStrictEqual(
      withSources(good({ files: ["dist", "src/web", "!src/web/**/*.test.ts"] })),
      [],
    )
    assert.deepStrictEqual(withSources(good({ files: ["dist", "src/web", "!src/server/x.ts"] })), [
      'packages/demo: "files": !src/server/x.ts leaves out nothing it publishes as sources',
    ])
    assert.deepStrictEqual(withSources(good()), [
      'packages/demo: publishes its "src/web" ("files")',
    ])
    assert.deepStrictEqual(check(good({ files: ["dist", "src/web"] })), [
      'packages/demo: "files": src/web is neither "dist", nor sources it is said to publish, nor what a plugin is read by',
    ])
  })

  it("a prepack that does not build, and a publishConfig that is not the mirror", () => {
    assert.match(
      check(good({ scripts: {} }))[0] ?? "",
      /builds before it is packed: node \.\.\/\.\.\/scripts\/build-packages\.mjs \./,
    )
    assert.match(
      check(good({ publishConfig: { access: "public", exports: { "./a": "./src/a.ts" } } }))[0] ??
        "",
      /"publishConfig\.exports" is the mirror of "exports": \{"\.\/a":"\.\/dist\/a\.js"\}/,
    )
    assert.match(
      check(good({ bin: { demo: "./src/bin.ts" } }))[0] ?? "",
      /"publishConfig\.bin" is the mirror of "bin"/,
    )
    assert.match(
      check(
        good({
          publishConfig: {
            access: "public",
            exports: { "./a": "./dist/a.js" },
            bin: { x: "./x.js" },
          },
        }),
      )[0] ?? "",
      /publishes a "bin" it does not have/,
    )
    assert.match(
      check(good({ exports: { "./a": "./lib/a.js" } }))[0] ?? "",
      /has a "exports" target outside \.\/src/,
    )
  })

  /** A published plugin that says it all: it publishes its manifest, and takes the app's as peers. */
  const plugin = (over: Record<string, unknown>): Manifest => ({
    ...good({ dependencies: {}, files: ["dist", "daive-plugin.json"], ...over }),
    plugin: true,
  })

  it("a published plugin that does not publish its manifest, and nothing of what it publishes beside its dist", () => {
    assert.deepStrictEqual(check(plugin({ files: ["dist"] })), [
      'packages/demo: publishes its "daive-plugin.json" ("files")',
    ])
    assert.deepStrictEqual(check(plugin({ files: ["dist", ...Object.keys(PLUGIN_FILES)] })), [])
    assert.deepStrictEqual(check(plugin({})), [])
    assert.deepStrictEqual(check(good({ files: ["dist", "daive-plugin.json", "docs"] })), [
      'packages/demo: "files": daive-plugin.json is neither "dist", nor sources it is said to publish, nor what a plugin is read by',
      'packages/demo: "files": docs is neither "dist", nor sources it is said to publish, nor what a plugin is read by',
    ])
  })

  it("a published plugin that depends on the app's packages rather than taking them as peers", () => {
    assert.deepStrictEqual(check(plugin({ dependencies: { "@daive/other": "workspace:*" } })), [
      'packages/demo: dependencies: @daive/other is the app\'s, a peer of a plugin ("peerDependencies")',
    ])
    assert.deepStrictEqual(
      check(plugin({ peerDependencies: { "@daive/other": "workspace:*" } })),
      [],
    )
  })

  it("a folder named as published that is no package, and sources said published that are not there", () => {
    assert.match(
      idleRules(manifestsJudged([], ["packages/gone"], {}))[0] ?? "",
      /published packages: packages\/gone: judged nothing/,
    )
    assert.match(
      idleRules(
        manifestsJudged([], [], { "packages/demo": { "src/web": "why" } }, () => false),
      )[0] ?? "",
      /published as sources: packages\/demo\/src\/web: judged nothing/,
    )
  })
})
