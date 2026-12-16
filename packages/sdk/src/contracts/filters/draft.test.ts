import { describe, expect, it } from "vitest"
import {
  addAt,
  anyOf,
  draftOfNamed,
  filterOfDraft,
  newFilterDraft,
  newGroup,
  removeAt,
  replaceAt,
  withField,
  withText,
  withTree,
} from "./draft.ts"
import {
  completeFilter,
  condition,
  EMPTY_FILTER,
  type FilterGrammar,
  type FilterGroup,
  printFilter,
} from "./filter.ts"

const grammar: FilterGrammar = {
  fields: [
    { name: "author", type: "person" },
    { name: "label", type: "label" },
    { name: "title", type: "contains" },
    { name: "draft", type: "flag" },
  ],
}

const print = (filter: FilterGroup) => printFilter(grammar, filter)

describe("a draft", () => {
  it("starts new from a first tree, or from what was made", () => {
    const first: FilterGroup = { ...EMPTY_FILTER, items: anyOf(grammar, "author", ["a", "b"]) }
    expect(newFilterDraft(grammar, first)).toMatchObject({
      id: null,
      name: "",
      text: "(author:a OR author:b)",
      error: null,
    })
    const made = draftOfNamed(grammar, { id: "f1", name: "Bob's", filter: "author:bob" })
    expect(made).toMatchObject({ id: "f1", name: "Bob's", text: "author:bob", error: null })
    // A stored text that no longer reads is shown as it is, with why.
    expect(draftOfNamed(grammar, { id: "f2", name: "Old", filter: "colour:red" }).error).not.toBe(
      null,
    )
  })

  it("keeps its text and its conditions in step; a text that does not read keeps the tree", () => {
    const draft = draftOfNamed(grammar, { id: "f1", name: "x", filter: "label:backend" })
    const typed = withText(grammar, draft, "label:backend OR author:me")
    expect(typed.tree.op).toBe("or")
    const broken = withText(grammar, typed, "label:backend OR")
    expect(broken.tree).toBe(typed.tree)
    expect(filterOfDraft(grammar, broken)).toBeNull()
    const built = withTree(grammar, broken, addAt(broken.tree, [], condition(grammar, "title")))
    expect(built.text).toBe("label:backend OR author:me")
    expect(built.error).toBeNull()
  })
})

describe("the tree", () => {
  const tree: FilterGroup = {
    ...EMPTY_FILTER,
    items: [condition(grammar, "label", "backend"), newGroup(grammar, "label")],
  }

  it("adds, replaces and removes at a path", () => {
    const added = addAt(tree, [1], condition(grammar, "author", "bob"))
    // The group's first condition has no value yet: left out.
    expect(print(completeFilter(grammar, added))).toBe("label:backend AND author:bob")
    const filled = replaceAt(added, [1, 0], condition(grammar, "label", "frontend"))
    expect(print(filled)).toBe("label:backend AND (label:frontend OR author:bob)")
    expect(print(removeAt(filled, [1]))).toBe("label:backend")
    expect(print(replaceAt(filled, [], { ...filled, op: "or" }))).toBe(
      "label:backend OR (label:frontend OR author:bob)",
    )
  })

  it("keeps a value across fields only when the field stays, and the negation always", () => {
    const one = condition(grammar, "author", "bob", { not: true })
    expect(withField(grammar, one, "author")).toEqual(one)
    expect(withField(grammar, one, "label")).toEqual(condition(grammar, "label", "", { not: true }))
  })
})
