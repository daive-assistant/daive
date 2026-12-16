import { assert, describe, it } from "@effect/vitest"
import {
  checkoutJudged,
  checkoutViolations,
  memberOf,
  ownPathsOf,
  READ,
  staleLeaves,
} from "./checkout.rules.ts"
import { idleRules } from "./idle.ts"
import { sourcesOf } from "./scan.ts"

describe("the core knows no checkout", () => {
  const sources = sourcesOf(...READ)

  it("reads the sources of each package, and the paths they resolve from their own place", () => {
    assert.deepStrictEqual(idleRules(checkoutJudged(sources)), [])
    assert.isAbove(ownPathsOf(sources), 2)
  })

  it("no source leaves its package, nor names a repository", () => {
    assert.deepStrictEqual(
      checkoutViolations(sources).map((v) => `${v.path}:${v.line}: ${v.message}`),
      [],
    )
  })

  it("every path marked as leaving the package is still there", () => {
    assert.deepStrictEqual(staleLeaves(sources), [])
  })
})

describe("the checkout rule rejects", () => {
  const at = (path: string, text: string, leaves = {}) =>
    checkoutViolations([{ path, text }], leaves).map((v) => v.line)
  const CONFIG = "packages/core/src/server/platform/Config.ts"

  it("a path that climbs out of the package", () => {
    assert.deepStrictEqual(
      at(CONFIG, 'const a = 1\nconst root = new URL("../../../../", import.meta.url)'),
      [2],
    )
    assert.deepStrictEqual(at(CONFIG, 'new URL("../../../../sdk/src", import.meta.url)'), [1])
    assert.deepStrictEqual(
      at("packages/sandbox/src/main.ts", 'new URL("../../core/package.json", import.meta.url)'),
      [1],
    )
  })

  it("a path it cannot read, and another way to say where the file is", () => {
    assert.deepStrictEqual(at(CONFIG, "new URL(up, import.meta.url)"), [1])
    assert.deepStrictEqual(at(CONFIG, "new URL(TABLE.gone, import.meta.url)"), [1])
    assert.deepStrictEqual(at(CONFIG, "join(import.meta.dirname, up)"), [1])
  })

  it("a member of a table that leaves the package, and not one that stays in it", () => {
    const launch = {
      path: "packages/core/src/cli/launch.ts",
      text: "new URL(ENTRIES.main, import.meta.url)",
    }
    const table = (main: string) => ({
      path: "packages/core/src/cli/commands.ts",
      text: `export const ENTRIES: Readonly<Record<string, string>> = {\n  main: "${main}",\n  sandbox: "@daive/sandbox/main",\n}`,
    })
    assert.strictEqual(
      memberOf([table("../server/main.ts")], "ENTRIES", "main"),
      "../server/main.ts",
    )
    assert.deepStrictEqual(checkoutViolations([launch, table("../server/main.ts")]), [])
    assert.deepStrictEqual(
      checkoutViolations([launch, table("../../../../apps/server/main.ts")]).map((v) => v.path),
      [launch.path],
    )
    // A table of another package is not read: what is installed apart is not the same files.
    assert.strictEqual(
      checkoutViolations([launch, { ...table("../server/main.ts"), path: "packages/sdk/src/a.ts" }])
        .length,
      1,
    )
  })

  it("the name of a repository, in code", () => {
    assert.deepStrictEqual(at(CONFIG, "export const REPOSITORY = folder"), [1])
  })

  it("a mark nothing uses", () => {
    assert.deepStrictEqual(
      staleLeaves([{ path: CONFIG, text: 'new URL("../x", import.meta.url)' }], {
        [CONFIG]: { "../../../../": "gone" },
      }),
      [`${CONFIG}: "../../../../" is marked as leaving the package, and is not there`],
    )
  })

  it("a folder that does not exist", () => {
    assert.match(
      idleRules(checkoutJudged([], ["packages/worker/src"]))[0] ?? "",
      /^the core knows no checkout: packages\/worker\/src: judged nothing/,
    )
  })

  it("but not a path of the package, the harnesses, a marked path, nor a word of a comment", () => {
    assert.deepStrictEqual(at(CONFIG, 'new URL("../../../package.json", import.meta.url)'), [])
    for (const harness of [
      "packages/core/src/testing/index.ts",
      "packages/sandbox/src/testing/index.ts",
    ]) {
      assert.deepStrictEqual(
        at(harness, 'export const CHECKOUT = new URL("../../../../", import.meta.url)'),
        [],
      )
    }
    assert.deepStrictEqual(
      at(CONFIG, 'new URL("../../../../x", import.meta.url)', {
        [CONFIG]: { "../../../../x": "why" },
      }),
      [],
    )
    assert.deepStrictEqual(at(CONFIG, "// REPOSITORY was here\nconst a = 1"), [])
  })
})
