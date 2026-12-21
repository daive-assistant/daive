import { DEFAULT_RADAR_POLICY, RADAR_LIMITS } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import { radarIssues } from "../../../src/server/workspaces/application/radarIssues.ts"

describe("radarIssues", () => {
  it("accepts the default policy and a list of patterns", () => {
    assert.deepStrictEqual(radarIssues(DEFAULT_RADAR_POLICY), [])
    assert.deepStrictEqual(
      radarIssues({ watch: false, ignore: ["docs/**", "!**/CHANGELOG.md"] }),
      [],
    )
  })

  it("refuses more patterns than the limit, blank ones not counted", () => {
    const many = Array.from({ length: RADAR_LIMITS.ignore + 1 }, (_, index) => `p${index}`)
    assert.deepStrictEqual(
      radarIssues({ watch: true, ignore: many }).map((issue) => issue.at),
      ["ignore"],
    )
    assert.deepStrictEqual(radarIssues({ watch: true, ignore: [...many.slice(1), "", " "] }), [])
  })

  it("names a pattern that is too long or not one line", () => {
    assert.deepStrictEqual(
      radarIssues({
        watch: true,
        ignore: ["ok", "x".repeat(RADAR_LIMITS.pattern + 1), "a\nb"],
      }).map((issue) => issue.at),
      ["ignore.1", "ignore.2"],
    )
  })
})
