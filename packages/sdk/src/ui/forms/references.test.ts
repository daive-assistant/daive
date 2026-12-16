import { describe, expect, it } from "vitest"
import {
  filterReferenceGroups,
  insertReference,
  openReference,
  referenceSegments,
} from "./references.ts"

describe("references in a text", () => {
  it("cuts a text into text and references, told known or not", () => {
    expect(
      referenceSegments("Review {{ start.mr }} and {{nope}}.", (path) => path === "start.mr"),
    ).toEqual([
      { text: "Review " },
      { text: "{{ start.mr }}", path: "start.mr", known: true },
      { text: " and " },
      { text: "{{nope}}", path: "nope", known: false },
      { text: "." },
    ])
  })

  it("finds the reference being typed, not a closed one", () => {
    expect(openReference("a {{ sta", 8)).toEqual({ from: 2, query: "sta" })
    expect(openReference("a {{ x }} b", 11)).toBeNull()
    expect(openReference("no braces", 3)).toBeNull()
  })

  it("puts the picked reference in place of what was typed, with what closed it", () => {
    expect(insertReference("a {{ sta }} b", 2, 8, "start.mr")).toEqual({
      text: "a {{ start.mr }} b",
      caret: 16,
    })
    expect(insertReference("ab", 1, 1, "x")).toEqual({ text: "a{{ x }}b", caret: 8 })
  })

  it("filters by the group's label and the item's path, accents folded", () => {
    const groups = [
      { label: "Lancement", items: [{ path: "start.mr" }, { path: "start.scope" }] },
      { label: "Mémoire", items: [{ path: "memory.findings" }] },
    ]
    expect(filterReferenceGroups(groups, "memoire").map((group) => group.label)).toEqual([
      "Mémoire",
    ])
    expect(filterReferenceGroups(groups, "scope")[0]?.items).toEqual([{ path: "start.scope" }])
    expect(filterReferenceGroups(groups, "")).toBe(groups)
  })
})
