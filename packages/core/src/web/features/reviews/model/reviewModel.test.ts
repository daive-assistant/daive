import { Annotation, FileAnchor, LinesAnchor } from "@daive/sdk/contracts"
import { describe, expect, it } from "vitest"
import {
  belowKeyOf,
  filesOf,
  isGenerated,
  noteIdOf,
  othersInCheckout,
  quotedOf,
  type ReviewDiffLine,
} from "./reviewModel.ts"

const added = (line: number, text: string): ReviewDiffLine => ({
  kind: "added",
  text,
  oldLine: null,
  newLine: line,
})
const removed = (line: number, text: string): ReviewDiffLine => ({
  kind: "removed",
  text,
  oldLine: line,
  newLine: null,
})
const context = (old: number, line: number, text: string): ReviewDiffLine => ({
  kind: "context",
  text,
  oldLine: old,
  newLine: line,
})

const LINES = [
  context(1, 1, "a"),
  context(2, 2, "b"),
  removed(3, "old c"),
  added(3, "new c"),
  added(4, "new d"),
  context(4, 5, "e"),
  context(5, 6, "f"),
  context(6, 7, "g"),
  context(7, 8, "h"),
]

const note = (anchor: LinesAnchor | FileAnchor) =>
  new Annotation({
    id: "note-000001",
    anchor,
    body: "why",
    suggestion: null,
    createdAt: 0,
    updatedAt: 0,
  })

describe("isGenerated", () => {
  it("folds locks, builds, minified files and snapshots, and nothing else", () => {
    expect(
      [
        "pnpm-lock.yaml",
        "web/yarn.lock",
        "packages/x/dist/index.js",
        "vendor/app.min.js",
        "src/__snapshots__/a.snap",
        "src/invoice.ts",
        "docs/distance.md",
      ].map(isGenerated),
    ).toEqual([true, true, true, true, true, false, false])
  })
})

describe("quotedOf", () => {
  it("quotes the new lines with the lines around them the diff shows", () => {
    expect(quotedOf(LINES, { side: "new", start: 3, end: 4 })).toEqual({
      quote: ["new c", "new d"],
      before: ["a", "b"],
      after: ["e", "f", "g"],
    })
  })

  it("quotes a removed line on the old side", () => {
    expect(quotedOf(LINES, { side: "old", start: 3, end: 3 })).toEqual({
      quote: ["old c"],
      before: ["a", "b"],
      after: ["e", "f", "g"],
    })
  })

  it("refuses lines the diff does not show, and more than 40", () => {
    expect(quotedOf(LINES, { side: "new", start: 8, end: 9 })).toBeNull()
    expect(quotedOf(LINES, { side: "new", start: 1, end: 41 })).toBeNull()
  })
})

describe("belowKeyOf", () => {
  const lines = new LinesAnchor({
    path: "a.ts",
    side: "new",
    start: 3,
    end: 4,
    quote: ["new c", "new d"],
    before: [],
    after: [],
  })
  it("draws a note under its last line where it is now, or where I wrote it", () => {
    expect(belowKeyOf(note(lines), { _tag: "Here", start: 5, end: 6, near: false })).toBe("new:6")
    expect(belowKeyOf(note(lines), { _tag: "Gone" })).toBe("new:4")
    expect(belowKeyOf(note(new FileAnchor({ path: "a.ts" })), null)).toBeNull()
  })

  it("counts the files of the notes", () => {
    expect(
      filesOf([
        note(lines),
        note(new FileAnchor({ path: "a.ts" })),
        note(new FileAnchor({ path: "b.ts" })),
      ]),
    ).toBe(2)
  })
})

describe("noteIdOf", () => {
  it("makes an id the server takes", () => {
    expect(noteIdOf("0f8fad5b-d9cb-469f-a165-70867728950e")).toMatch(/^[A-Za-z0-9_-]{8,40}$/)
  })
})

describe("othersInCheckout", () => {
  const at = (id: string, cwd: string, worktree: string | null = null) => ({
    id,
    cwd,
    worktree: worktree === null ? null : ({ path: worktree } as never),
  })
  it("counts the other open sessions of the same checkout, a folder of it included", () => {
    const mine = at("a", "/repo")
    expect(
      othersInCheckout(mine, [
        mine,
        at("b", "/repo"),
        at("c", "/repo/src"),
        at("d", "/repo-other"),
        at("e", "/repo", "/trees/feat"),
      ]),
    ).toBe(2)
    expect(othersInCheckout(at("e", "/repo", "/trees/feat"), [mine, at("b", "/repo")])).toBe(0)
  })
})
