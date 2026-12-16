import { describe, expect, it } from "vitest"
import { capResults, marksIn, modeOf, rankResults, type SearchText } from "./rank.ts"

const byTitle = (text: string): ReadonlyArray<SearchText> => [{ text, weight: 1 }]

const titles = (query: string, items: ReadonlyArray<string>) =>
  rankResults(items, byTitle, query).map(({ item }) => item)

describe("rankResults", () => {
  it("finds nothing for an empty query", () => {
    expect(rankResults(["a"], byTitle, "  ")).toEqual([])
  })

  it("folds case and accents", () => {
    expect(titles("cafe", ["Café", "Sessions"])).toEqual(["Café"])
    expect(titles("RÉSUMÉ", ["résumé draft"])).toEqual(["résumé draft"])
  })

  it("puts a whole word at the start first, then a word start, then anywhere", () => {
    expect(titles("ses", ["Prosessions", "My sessions", "Sessions"])).toEqual([
      "Sessions",
      "My sessions",
      "Prosessions",
    ])
  })

  it("finds characters in order within the spread, and not beyond", () => {
    expect(titles("fxl", ["fix-login-redirect"])).toEqual(["fix-login-redirect"])
    expect(titles("fz", ["f-----------------z"])).toEqual([])
  })

  it("needs every word, in any of the texts", () => {
    const items = [
      { title: "fix-login", place: "api" },
      { title: "fix-login", place: "web" },
    ]
    const ranked = rankResults(
      items,
      (item) => [
        { text: item.title, weight: 1 },
        { text: item.place, weight: 0.5 },
      ],
      "login web",
    )
    expect(ranked.map(({ item }) => item.place)).toEqual(["web"])
    expect(ranked[0]?.ranges).toEqual([[[4, 9]], [[0, 3]]])
  })

  it("weighs a lesser text less", () => {
    const items = [
      { title: "other", meta: "api" },
      { title: "api", meta: "other" },
    ]
    const ranked = rankResults(
      items,
      (item) => [
        { text: item.title, weight: 1 },
        { text: item.meta, weight: 0.5 },
      ],
      "api",
    )
    expect(ranked.map(({ item }) => item.title)).toEqual(["api", "other"])
  })

  it("keeps the given order between equal scores, and cuts at the limit", () => {
    expect(titles("a", ["a", "a", "a"]).length).toBe(3)
    expect(rankResults(["ab", "ac", "ad"], byTitle, "a", 2).map(({ item }) => item)).toEqual([
      "ab",
      "ac",
    ])
  })

  it("marks the found characters as merged ranges, surrogate pairs whole", () => {
    expect(rankResults(["My sessions"], byTitle, "sess")[0]?.ranges).toEqual([[[3, 7]]])
    expect(rankResults(["😀 ab"], byTitle, "ab")[0]?.ranges).toEqual([[[3, 5]]])
  })
})

describe("modeOf", () => {
  it("reads the prefixes", () => {
    expect(modeOf("> theme")).toEqual({ mode: "commands", text: "theme" })
    expect(modeOf("?keys")).toEqual({ mode: "all", text: "?keys" })
    expect(modeOf("team/api!42")).toEqual({ mode: "all", text: "team/api!42" })
  })
})

describe("capResults", () => {
  it("caps a group unless it is expanded", () => {
    expect(capResults([1, 2, 3, 4, 5, 6, 7], 5, false)).toEqual({
      shown: [1, 2, 3, 4, 5],
      hidden: 2,
    })
    expect(capResults([1, 2, 3, 4, 5, 6, 7], 5, true).hidden).toBe(0)
    expect(capResults([1, 2], 5, false)).toEqual({ shown: [1, 2], hidden: 0 })
  })
})

describe("marksIn", () => {
  it("marks each word of the query where it stands whole, accents and case folded", () => {
    expect(marksIn("Waits for my reply · api", "api")).toEqual([[21, 24]])
    expect(marksIn("Élan api", "elan API")).toEqual([
      [0, 4],
      [5, 8],
    ])
  })

  it("marks nothing for words it does not hold whole, or an empty query", () => {
    expect(marksIn("team/api!37", "tm")).toEqual([])
    expect(marksIn("team/api!37", "  ")).toEqual([])
  })
})
