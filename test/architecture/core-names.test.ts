import { assert, describe, it } from "@effect/vitest"
import {
  type AllowedName,
  allowedNames,
  coreFolders,
  coreNamesJudged,
  coreTopsJudged,
  nameViolations,
} from "./core-names.rules.ts"
import { idleRules } from "./idle.ts"
import { pluginIds, workspaceTops } from "./layout.ts"
import { type Source, sourcesOf } from "./scan.ts"

describe("the core knows no feature", () => {
  const ids = pluginIds()
  // The core's code, not its tests: a test next to the code, and the fixtures only tests import
  // (`testFixtures.ts`), may take a plugin's names as data.
  const sources = sourcesOf(...coreFolders()).filter(
    (source) => !/(\.test\.tsx?|\/testFixtures\.ts)$/.test(source.path),
  )
  const allowed = allowedNames()

  it("has plugins to look for and sources to read", () => {
    assert.isAbove(ids.length, 0)
    assert.isAbove(sources.length, 0)
  })

  it("reads sources in every folder it names, but those said not to be there (idle.ts)", () => {
    assert.deepStrictEqual(idleRules(coreNamesJudged(sources, ids)), [])
  })

  it("says of every top of the workspace whether it is the core (idle.ts)", () => {
    assert.deepStrictEqual(idleRules(coreTopsJudged(workspaceTops())), [])
  })

  it("fails on a top the workspace gains, until it is read or said not to be the core", () => {
    const [message, ...others] = idleRules(coreTopsJudged([...workspaceTops(), "tools"]))
    assert.deepStrictEqual(others, [])
    assert.match(message ?? "", /the workspace's tools\/: judged nothing/)
  })

  it("names no plugin, nor its route, in packages/", () => {
    assert.deepStrictEqual(
      nameViolations(sources, ids, allowed).map(
        (v) => `${v.path}:${v.line}: "${v.literal}" names the plugin ${v.plugin}`,
      ),
      [],
    )
  })

  it("justifies every exception, and keeps none that no longer applies", () => {
    for (const entry of allowed) {
      assert.isAbove(entry.reason.trim().length, 10, `${entry.path}: say why "${entry.literal}"`)
    }
    const holding = (entry: AllowedName) =>
      nameViolations(
        sources.filter((source) => source.path === entry.path),
        ids,
        [],
      ).some((v) => v.literal === entry.literal)
    for (const entry of allowed) {
      assert.isTrue(holding(entry), `${entry.path} no longer holds "${entry.literal}": remove it`)
    }
  })
})

describe("the plugin names", () => {
  const source = (text: string): Source => ({ path: "packages/core/src/server/a.ts", text })
  const found = (text: string, allowed: ReadonlyArray<AllowedName> = []) =>
    nameViolations([source(text)], ["hello", "gitlab"], allowed).map((v) => v.literal)

  it("catch an id, a kind, a tool, a page and a package", () => {
    assert.deepStrictEqual(
      found(
        [
          `const a = "hello"`,
          `const b = "gitlab.merge_request"`,
          `const c = 'hello_say'`,
          "const d = `/p/gitlab/board`",
          `const e = "@daive/plugin-hello/server"`,
        ].join("\n"),
      ),
      [
        "hello",
        "gitlab.merge_request",
        "hello_say",
        "/p/gitlab/board",
        "@daive/plugin-hello/server",
      ],
    )
  })

  it("let a word that only contains an id go by", () => {
    assert.deepStrictEqual(
      found(
        `const a = "hello world"; const b = "say hello"; const c = "/p/gitlabs"; const d = "plugin-hello-extra"`,
      ),
      [],
    )
  })

  it("ignore comments", () => {
    assert.deepStrictEqual(found(`// "hello"\n/* "gitlab.mr" */\nconst a = 1`), [])
  })

  it("fail over a folder that does not exist, unless the table says it is not there", () => {
    const sources = [source(`const a = 1`)]
    const judged = (folders: ReadonlyArray<string>, absent: Record<string, string> = {}) =>
      idleRules(coreNamesJudged(sources, ["hello"], folders, absent))
    assert.deepStrictEqual(judged(["packages/core/src"]), [])
    const [message, ...others] = judged(["packages/core/src", "packages/core/lib"])
    assert.deepStrictEqual(others, [])
    assert.match(message ?? "", /^the core knows no feature: packages\/core\/lib: judged nothing/)
    assert.deepStrictEqual(
      judged(["packages/core/src", "packages/sandbox/src"], {
        "packages/sandbox/src": "no code there",
      }),
      [],
    )
    assert.match(
      idleRules(coreNamesJudged(sources, [], ["packages/core/src"], {}))[0] ?? "",
      /the plugins it looks for .*: judged nothing/,
    )
  })

  it("let an allowed literal go by, in its file only", () => {
    const allowed = [
      { path: "packages/core/src/server/a.ts", literal: "hello", reason: "an example in a doc" },
    ]
    assert.deepStrictEqual(found(`const a = "hello"`, allowed), [])
    assert.deepStrictEqual(
      nameViolations(
        [{ path: "packages/core/src/web/b.ts", text: `const a = "hello"` }],
        ["hello"],
        allowed,
      ).length,
      1,
    )
  })
})
