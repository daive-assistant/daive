import { assert, describe, it } from "@effect/vitest"
import { ENTRIES, SANDBOX_DEVTOOLS } from "../../packages/core/src/cli/commands.ts"
import { idleRules } from "./idle.ts"
import {
  LICENSE,
  type Manifest,
  manifestsJudged,
  manifestViolations,
  missingExports,
  NODE,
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
      missingExports([{ folder: "packages/demo", json: { exports: { "./a": "./src/a.ts" } } }], {
        "packages/demo": ["./a", "./web"],
        "packages/gone": ["./main"],
      }),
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

describe("the manifest rules reject", () => {
  const good = (over: Record<string, unknown> = {}): Manifest => ({
    folder: "packages/demo",
    json: {
      name: "@daive/demo",
      version: "1.0.0",
      license: LICENSE,
      engines: { node: NODE },
      exports: { "./a": "./src/a.ts" },
      dependencies: { effect: "catalog:", "@daive/other": "workspace:*" },
      ...over,
    },
  })
  const check = (...manifests: ReadonlyArray<Manifest>) =>
    manifestViolations(manifests, ["packages/demo"], () => true)

  it("nothing of a manifest that says it all", () => {
    assert.deepStrictEqual(check(good()), [])
  })

  it("a package that lost private without being named, and a named one that is private", () => {
    const other = { ...good(), folder: "examples/demo/plugins/other" }
    assert.match(check(good(), other)[0] ?? "", /^examples\/demo\/plugins\/other: is not private/)
    assert.match(
      check(good(), { folder: ".", json: { name: "root" } })[0] ?? "",
      /^\.: is not private/,
    )
    assert.match(check(good({ private: true }))[0] ?? "", /is private/)
    assert.deepStrictEqual(check(good(), { ...other, json: { private: true } }), [])
  })

  it("another Node, another license or none, two versions", () => {
    assert.match(check(good({ engines: { node: ">=20" } }))[0] ?? "", /asks for Node >=22\.18/)
    assert.match(check(good({ license: undefined }))[0] ?? "", /names its license, MIT/)
    assert.match(check(good({ license: "ISC" }))[0] ?? "", /names its license, MIT/)
    const second = { ...good({ name: "@daive/two", version: "0.1.0" }), folder: "packages/two" }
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
    const kept = { folder: "examples/kept", json: { name: "@daive/kept", private: true } }
    assert.match(
      check(good({ peerDependencies: { "@daive/kept": "workspace:^" } }), kept)[0] ?? "",
      /peerDependencies: @daive\/kept is not published \(examples\/kept\)/,
    )
  })

  it("an entry or a command whose file is not there, private or not", () => {
    const missing = (path: string) => path !== "packages/demo/src/gone.ts"
    assert.deepStrictEqual(
      manifestViolations(
        [good({ exports: { "./a": "./src/a.ts", "./gone": "./src/gone.ts" } })],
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

  it("a folder named as published that is no package", () => {
    assert.match(
      idleRules(manifestsJudged([], ["packages/gone"]))[0] ?? "",
      /published packages: packages\/gone: judged nothing/,
    )
  })
})
