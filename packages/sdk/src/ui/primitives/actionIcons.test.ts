import { describe, expect, it } from "vitest"
import { ACTION_ICONS, actionIconEntry, ICON_CATEGORIES, searchIcons } from "./actionIcons.ts"
import { IconMessages, IconWordsMessages } from "./iconMessages.ts"

/** The names a reader sees and searches. */
const english = (icon: (typeof ACTION_ICONS)[number]) => ({
  label: IconMessages.messages.en[icon.name],
  words: IconWordsMessages.messages.en[icon.name],
  category: IconMessages.messages.en[`category.${icon.category}`],
})
const names = (query: string) => searchIcons(query, english).map((icon) => icon.name)

describe("ACTION_ICONS", () => {
  it("names each icon once, a label and words for each, a category each, ▶ first", () => {
    const all = ACTION_ICONS.map((icon) => icon.name)
    expect(new Set(all).size).toBe(all.length)
    expect(all[0]).toBe("play")
    expect(all.length).toBeGreaterThan(400)
    const labels = Object.keys(IconMessages.messages.en).filter(
      (key) => !key.startsWith("category."),
    )
    expect(labels.sort()).toEqual([...all].sort())
    expect(Object.keys(IconWordsMessages.messages.en).sort()).toEqual([...all].sort())
    for (const category of ICON_CATEGORIES)
      expect(ACTION_ICONS.some((icon) => icon.category === category)).toBe(true)
  })

  it("keeps the names Daive first offered: the files hold them", () => {
    for (const name of ["play", "git-branch", "git-pull-request", "rocket", "trash-2", "code-xml"])
      expect(actionIconEntry(name)?.name).toBe(name)
  })

  it("gives each icon a label of its own", () => {
    const labels = ACTION_ICONS.map((icon) => IconMessages.messages.en[icon.name])
    expect(new Set(labels).size).toBe(labels.length)
  })
})

describe("searchIcons", () => {
  it("finds them all, in order, for a blank search", () => {
    expect(searchIcons("  ", english)).toBe(ACTION_ICONS)
  })

  it("finds by the beginning of a word of the label, the words, the name or the category", () => {
    expect(names("rocket")).toContain("rocket")
    expect(names("deplo")).toContain("rocket")
    expect(names("mr")).toContain("git-pull-request")
    expect(names("pull request")).toContain("git-pull-request")
    expect(names("git-branch")).toContain("git-branch")
    // A whole category by its name.
    expect(names("security").length).toBeGreaterThan(10)
    // The middle of a word is not its beginning.
    expect(names("ocket")).toEqual([])
  })

  it("puts first the icons whose label begins with what is typed", () => {
    const found = names("mer")
    expect(found[0]).toBe("git-merge")
    expect(found).toContain("git-pull-request")
    expect(names("rock")[0]).toBe("rocket")
    expect(names("bran")[0]).toBe("git-branch")
  })

  it("needs every word typed", () => {
    expect(names("merge closed")).toEqual(["git-pull-request-closed"])
  })
})
