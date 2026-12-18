/**
 * Daive has one version, the root's: every package of the workspace carries it, so that what the
 * interface shows (the server reads `packages/core/package.json`, `AppInfo`) is the release's, and
 * the packages published together say the same.
 */

import { assert, describe, it } from "@effect/vitest"
import { idleRules, type Judged } from "./idle.ts"
import { realWorld, type World } from "./layout.ts"
import { readRepoFile } from "./scan.ts"

const versionOf = (path: string): unknown =>
  (JSON.parse(readRepoFile(path)) as { version?: unknown }).version

const PACKAGES = ["packages/core", "packages/sandbox", "packages/sdk"]

/** What the rule judged (`idle.ts`): the `package.json` of each folder it names. */
const versionJudged = (
  world: World,
  packages: ReadonlyArray<string> = PACKAGES,
): ReadonlyArray<Judged> =>
  packages.map((folder) => ({
    rule: `the version of ${folder} (${folder}/package.json)`,
    count: world.exists(`${folder}/package.json`) ? 1 : 0,
  }))

describe("the version of Daive", () => {
  it("is read in every folder the rule names (idle.ts)", () => {
    assert.deepStrictEqual(idleRules(versionJudged(realWorld)), [])
  })

  it("is the root's, in every package", () => {
    const version = versionOf("package.json")
    assert.match(String(version), /^\d+\.\d+\.\d+(?:-[a-z]+\.\d+)?$/)
    for (const folder of PACKAGES) {
      assert.strictEqual(versionOf(`${folder}/package.json`), version, folder)
    }
  })

  it("fails over a folder that does not exist", () => {
    const world: World = {
      exists: (path) => path !== "packages/sandbox/package.json",
      pluginDependencies: () => [],
      packageDependencies: () => new Set(),
    }
    assert.deepStrictEqual(idleRules(versionJudged(world)), [
      "the version of packages/sandbox (packages/sandbox/package.json): judged nothing. If what it names moved, name it where it is now",
    ])
  })
})
