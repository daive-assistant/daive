import { describe, expect, it } from "vitest"
import { rangesOf, segmentsOf } from "./highlightRanges.ts"

describe("segmentsOf", () => {
  it("cuts a text around the matched ranges", () => {
    expect(segmentsOf("feat/login-page", [[5, 10]])).toEqual([
      { text: "feat/", match: false },
      { text: "login", match: true },
      { text: "-page", match: false },
    ])
  })

  it("sorts, merges and clips the ranges", () => {
    expect(
      segmentsOf("abcdef", [
        [4, 99],
        [0, 2],
        [1, 3],
      ]),
    ).toEqual([
      { text: "abc", match: true },
      { text: "d", match: false },
      { text: "ef", match: true },
    ])
  })

  it("gives the whole text when nothing matched", () => {
    expect(segmentsOf("abc", [])).toEqual([{ text: "abc", match: false }])
  })
})

describe("rangesOf", () => {
  it("finds every match, accents and case aside", () => {
    expect(rangesOf("Implémenter l'issue", "IMPLEMENT")).toEqual([[0, 9]])
    expect(rangesOf("ci et ci", "ci")).toEqual([
      [0, 2],
      [6, 8],
    ])
  })

  it("keeps the characters a folding leaves, backticks too", () => {
    expect(rangesOf("run `npm test`", "npm")).toEqual([[5, 8]])
  })

  it("finds nothing for a blank query", () => {
    expect(rangesOf("anything", " ")).toEqual([])
  })
})
