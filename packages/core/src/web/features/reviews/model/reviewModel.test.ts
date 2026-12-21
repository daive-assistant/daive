import { Annotation, FileAnchor, LinesAnchor } from "@daive/sdk/contracts"
import { describe, expect, it } from "vitest"
import {
  belowKeyOf,
  filesOf,
  isChangedVerdict,
  isGenerated,
  noteIdOf,
  notesInOrder,
  othersInCheckout,
  quotedOf,
  type ReviewDiffLine,
  stepNote,
  verdictOf,
  warningOf,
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

describe("notesInOrder and stepNote", () => {
  const on = (id: string, path: string, start: number | null) => ({
    note: new Annotation({
      id: `note-${id}`,
      anchor:
        start === null
          ? new FileAnchor({ path })
          : new LinesAnchor({
              path,
              side: "new",
              start,
              end: start,
              quote: ["x"],
              before: [],
              after: [],
            }),
      body: "why",
      suggestion: null,
      createdAt: 0,
      updatedAt: 0,
    }),
  })
  const order = notesInOrder(
    ["b.ts", "a.ts"],
    [
      on("a-12", "a.ts", 12),
      on("gone", "z.ts", 1),
      on("b-3", "b.ts", 3),
      on("a-file", "a.ts", null),
      on("a-2", "a.ts", 2),
    ],
  )

  it("goes by the list of files, then the line, the whole file first, the files not listed last", () => {
    expect(order.map((one) => one.note.id.slice(5))).toEqual([
      "b-3",
      "a-file",
      "a-2",
      "a-12",
      "gone",
    ])
  })

  it("steps to the next or the previous note, around the ends, from the first or the last", () => {
    expect(stepNote(order, null, 1)?.note.id.slice(5)).toBe("b-3")
    expect(stepNote(order, null, -1)?.note.id.slice(5)).toBe("gone")
    expect(stepNote(order, "note-a-2", 1)?.note.id.slice(5)).toBe("a-12")
    expect(stepNote(order, "note-a-2", -1)?.note.id.slice(5)).toBe("a-file")
    expect(stepNote(order, "note-gone", 1)?.note.id.slice(5)).toBe("b-3")
    expect(stepNote([], null, 1)).toBeNull()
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

describe("the verdict of a note of a round", () => {
  const lines = (side: "new" | "old", suggestion: string | null = null) => {
    const anchor = new LinesAnchor({
      path: "src/invoice.ts",
      side,
      start: 11,
      end: 11,
      quote: ["  const cents = Math.round(net * (1 + 0.2))"],
      before: ["  const net = sum(lines)"],
      after: ["  return cents"],
    })
    return {
      note: new Annotation({
        id: "note-0001",
        anchor,
        body: "VAT per country.",
        suggestion,
        createdAt: 1,
        updatedAt: 1,
      }),
      from: anchor,
    }
  }
  const file = {
    note: new Annotation({
      id: "note-0002",
      anchor: new FileAnchor({ path: "src/invoice.test.ts" }),
      body: "Test the rounding.",
      suggestion: null,
      createdAt: 1,
      updatedAt: 1,
    }),
    from: new FileAnchor({ path: "src/invoice.test.ts" }),
  }
  const here = { _tag: "Here", start: 11, end: 11, near: false } as const
  const changedTo = (now: ReadonlyArray<string>) =>
    ({ _tag: "Changed", start: 11, end: 11, now }) as const

  it("tells each line of the table", () => {
    const suggested = lines("new", "  const cents = Math.round(net * (1 + vatOf(country)))")
    expect(
      verdictOf(
        suggested,
        changedTo(["  const cents = Math.round(net * (1 + vatOf(country)))  "]),
        true,
      ),
    ).toBe("applied")
    expect(verdictOf(lines("new", ""), { _tag: "Gone" }, true)).toBe("applied")
    expect(verdictOf(suggested, changedTo(["  const cents = 0"]), true)).toBe("changed")
    expect(verdictOf(lines("new"), changedTo(["  const cents = 0"]), true)).toBe("changed")
    expect(verdictOf(lines("new"), { ...here, near: true }, true)).toBe("changedAround")
    expect(verdictOf(lines("new"), here, true)).toBe("untouched")
    expect(verdictOf(lines("new"), here, false)).toBe("untouched")
    expect(verdictOf(lines("new"), { _tag: "Gone" }, true)).toBe("removed")
    expect(verdictOf(lines("old"), { _tag: "Back", start: 11, end: 11 }, true)).toBe("restored")
    expect(verdictOf(lines("old"), here, true)).toBe("untouched")
    expect(verdictOf({ ...lines("new"), from: null }, { _tag: "Gone" }, true)).toBe("removed")
    expect(
      verdictOf(lines("new"), { _tag: "Unread", reason: { literal: "too large" } }, null),
    ).toBe("unread")
    expect(verdictOf(file, { ...here, start: 1 }, true)).toBe("changed")
    expect(verdictOf(file, { ...here, start: 1 }, false)).toBe("untouched")
    expect(verdictOf(file, { _tag: "Gone" }, true)).toBe("removed")
  })

  it("warns when Claude says done of untouched lines: orange when the file did not move", () => {
    const done = { said: "done", words: "", at: 1 } as const
    expect(warningOf("untouched", done, false)).toBe("unchangedFile")
    expect(warningOf("untouched", done, true)).toBe("linesUntouched")
    expect(warningOf("untouched", done, null)).toBeNull()
    expect(warningOf("changed", done, true)).toBeNull()
    expect(warningOf("untouched", { ...done, said: "notDone" }, false)).toBeNull()
    expect(warningOf("untouched", null, false)).toBeNull()
  })

  it("counts as changed what the code moved", () => {
    expect(
      (["applied", "changed", "changedAround", "removed", "restored"] as const).every(
        isChangedVerdict,
      ),
    ).toBe(true)
    expect(isChangedVerdict("untouched")).toBe(false)
    expect(isChangedVerdict("unread")).toBe(false)
  })
})
