import { readCommand, VOCABULARY_ONLY } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import { checkScriptsOf, scriptsOf } from "../../../../src/server/sessions/domain/packageChecks.ts"

describe("scriptsOf", () => {
  it("reads the string scripts of a package.json, and nothing from one that does not read", () => {
    assert.deepStrictEqual(
      scriptsOf(JSON.stringify({ scripts: { verify: "pnpm lint", n: 3, dev: "vite" } })),
      { verify: "pnpm lint", dev: "vite" },
    )
    assert.deepStrictEqual(scriptsOf("{ not json"), {})
    assert.deepStrictEqual(scriptsOf("[]"), {})
    assert.deepStrictEqual(scriptsOf(JSON.stringify({ scripts: ["a"] })), {})
    assert.deepStrictEqual(scriptsOf(JSON.stringify({ name: "x" })), {})
  })
})

describe("checkScriptsOf", () => {
  it("takes the kinds of a script's text, and of its name", () => {
    assert.deepStrictEqual(
      checkScriptsOf({
        verify: "biome check . && vitest run",
        "test:unit": "node scripts/unit.mjs",
        build: "tsc",
        dev: "vite",
        start: "node server.js",
      }),
      {
        verify: ["test", "lint"],
        "test:unit": ["test"],
        build: ["typecheck", "build"],
      },
    )
  })

  it("follows a script that calls another, once", () => {
    const scripts = {
      ci: "pnpm run check-all",
      "check-all": "tsc --noEmit && vitest run",
      deep: "pnpm run ci",
    }
    // `deep` calls `ci`, which is a check only once followed: one hop, not two.
    assert.deepStrictEqual(checkScriptsOf(scripts), {
      ci: ["test", "typecheck"],
      "check-all": ["test", "typecheck"],
    })
  })

  it("leaves out what checks nothing, and a name that is no shell word", () => {
    assert.deepStrictEqual(checkScriptsOf({ dev: "vite", "a b; rm": "echo hi" }), {})
  })

  it("makes a command unknown before a check once the script is known", () => {
    const known = { scripts: checkScriptsOf({ verify: "biome check && vitest run" }), extra: [] }
    assert.deepStrictEqual(readCommand("pnpm verify", VOCABULARY_ONLY).checks, [])
    assert.deepStrictEqual(readCommand("pnpm verify", known).checks, ["test", "lint"])
    assert.deepStrictEqual(readCommand("npm run verify", known).checks, ["test", "lint"])
    assert.isTrue(readCommand("pnpm verify", known).tells.pass)
  })
})
