import { describe, expect, it } from "vitest"
import { foldText, moveActive, namesAnOption, rankOptions, toggleValue } from "./comboboxOptions.ts"

const BRANCHES = [
  { label: "main" },
  { label: "feat/login-page" },
  { label: "fix/main-crash" },
  { label: "Café/release", keywords: ["summer"] },
  { label: "domain" },
]

describe("rankOptions", () => {
  it("keeps every option, in order, for a blank query", () => {
    expect(rankOptions(BRANCHES, "  ").map((entry) => entry.option.label)).toEqual(
      BRANCHES.map((branch) => branch.label),
    )
  })

  it("ranks the whole label, then its start, then a word's start, then anywhere", () => {
    expect(rankOptions(BRANCHES, "main").map((entry) => entry.option.label)).toEqual([
      "main",
      "fix/main-crash",
      "domain",
    ])
  })

  it("tells where the label matched, ignoring case and accents", () => {
    const [first] = rankOptions(BRANCHES, "cafe")
    expect(first?.option.label).toBe("Café/release")
    expect(first?.ranges).toEqual([[0, 4]])
    expect(rankOptions(BRANCHES, "LOGIN")[0]?.ranges).toEqual([[5, 10]])
  })

  it("finds an option by a keyword, after the labels", () => {
    expect(
      rankOptions(BRANCHES, "summer").map((entry) => [entry.option.label, entry.ranges]),
    ).toEqual([["Café/release", []]])
  })

  it("folds accents and case", () => {
    expect(foldText("Éclair")).toBe("eclair")
  })
})

describe("moveActive", () => {
  const enabled = [true, false, true, true, false]

  it("moves down and up, skipping what cannot be picked, and wraps", () => {
    expect(moveActive(enabled, -1, 1)).toBe(0)
    expect(moveActive(enabled, 0, 1)).toBe(2)
    expect(moveActive(enabled, 3, 1)).toBe(0)
    expect(moveActive(enabled, 0, -1)).toBe(3)
    expect(moveActive(enabled, -1, -1)).toBe(3)
  })

  it("jumps to the first and the last option that can be picked", () => {
    expect(moveActive(enabled, 2, "first")).toBe(0)
    expect(moveActive(enabled, 0, "last")).toBe(3)
  })

  it("gives -1 when nothing can be picked", () => {
    expect(moveActive([false, false], 0, 1)).toBe(-1)
    expect(moveActive([], -1, 1)).toBe(-1)
  })
})

describe("choices", () => {
  it("toggles a value of a multiple choice", () => {
    expect(toggleValue(["a", "b"], "b")).toEqual(["a"])
    expect(toggleValue(["a"], "b")).toEqual(["a", "b"])
  })

  it("knows when a typed value names an option already", () => {
    expect(namesAnOption(BRANCHES, " MAIN ")).toBe(true)
    expect(namesAnOption(BRANCHES, "mai")).toBe(false)
  })
})
