import { describe, expect, it } from "vitest"
import {
  ignoreOfText,
  radarDraftOf,
  radarPolicyOf,
  sameRadarDraft,
  textOfIgnore,
} from "./radarPolicyModel.ts"

describe("the radar fields of a workspace's settings", () => {
  it("reads one pattern per line, trimmed, without the blank ones", () => {
    expect(ignoreOfText("docs/**\n\n  !**/CHANGELOG.md  \r\nsrc/a.ts\n")).toEqual([
      "docs/**",
      "!**/CHANGELOG.md",
      "src/a.ts",
    ])
    expect(ignoreOfText("")).toEqual([])
  })

  it("shows the patterns one per line and saves them back", () => {
    const policy = { watch: false, ignore: ["a/**", "!b"] }
    expect(textOfIgnore(policy.ignore)).toBe("a/**\n!b")
    expect(radarPolicyOf(radarDraftOf(policy))).toEqual(policy)
  })

  it("does not count a typed blank line or a space as a change", () => {
    const saved = radarDraftOf({ watch: true, ignore: ["a"] })
    expect(sameRadarDraft(saved, { ...saved, ignore: "a\n\n " })).toBe(true)
    expect(sameRadarDraft(saved, { ...saved, ignore: "a\nb" })).toBe(false)
    expect(sameRadarDraft(saved, { ...saved, watch: false })).toBe(false)
  })
})
