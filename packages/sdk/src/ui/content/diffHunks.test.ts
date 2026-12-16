import { describe, expect, it } from "vitest"
import {
  type DiffLine,
  diffHunks,
  diffStats,
  foldContext,
  parsePatch,
  splitRows,
} from "./diffHunks.ts"

const PATCH = [
  "diff --git a/src/app.ts b/src/app.ts",
  "index 1111111..2222222 100644",
  "--- a/src/app.ts",
  "+++ b/src/app.ts",
  "@@ -10,4 +10,5 @@ export const main = () => {",
  " const a = 1",
  "-const b = 2",
  "+const b = 3",
  "+const c = 4",
  "",
  " return a",
  "\\ No newline at end of file",
  "",
].join("\n")

describe("parsePatch", () => {
  it("numbers each line in the old and the new file, and skips the file headers", () => {
    const [hunk] = parsePatch(PATCH)
    expect(hunk?.header).toBe("@@ -10,4 +10,5 @@ export const main = () => {")
    expect(hunk?.lines.map((line) => [line.kind, line.oldLine, line.newLine, line.text])).toEqual([
      ["context", 10, 10, "const a = 1"],
      ["removed", 11, null, "const b = 2"],
      ["added", null, 11, "const b = 3"],
      ["added", null, 12, "const c = 4"],
      ["context", 12, 13, ""],
      ["context", 13, 14, "return a"],
    ])
  })

  it("reads several hunks and gives none for a text without one", () => {
    const two = `${PATCH}@@ -40 +41 @@\n-x\n+y\n`
    expect(parsePatch(two)).toHaveLength(2)
    expect(parsePatch(two)[1]?.lines.map((line) => line.oldLine ?? line.newLine)).toEqual([40, 41])
    expect(parsePatch("Binary files differ")).toEqual([])
  })
})

describe("diffHunks", () => {
  it("builds hunks from two texts, numbered from the first line given", () => {
    const hunks = diffHunks("a\nb\nc\n", "a\nB\nc\n", { firstLine: 20 })
    expect(hunks).toHaveLength(1)
    expect(hunks[0]?.header).toBe("@@ -20,3 +20,3 @@")
    expect(hunks[0]?.lines.map((line) => [line.kind, line.oldLine, line.newLine])).toEqual([
      ["context", 20, 20],
      ["removed", 21, null],
      ["added", null, 21],
      ["context", 22, 22],
    ])
  })

  it("gives no hunk for equal texts", () => {
    expect(diffHunks("same\n", "same\n")).toEqual([])
  })

  it("counts what a diff adds and removes", () => {
    expect(diffStats(parsePatch(PATCH))).toEqual({ added: 2, removed: 1 })
  })
})

const context = (n: number, from = 1): ReadonlyArray<DiffLine> =>
  Array.from({ length: n }, (_, index) => ({
    kind: "context" as const,
    text: `line ${from + index}`,
    oldLine: from + index,
    newLine: from + index,
  }))
const added: DiffLine = { kind: "added", text: "new", oldLine: null, newLine: 99 }

describe("foldContext", () => {
  it("keeps three lines next to each change and folds the rest of a long run", () => {
    const segments = foldContext([added, ...context(12), added])
    expect(segments.map((segment) => [segment.type, segment.lines.length])).toEqual([
      ["lines", 4],
      ["fold", 6],
      ["lines", 4],
    ])
  })

  it("keeps no line before the first change or after the last one", () => {
    const segments = foldContext([...context(10), added, ...context(10)])
    expect(segments.map((segment) => [segment.type, segment.lines.length])).toEqual([
      ["fold", 7],
      ["lines", 7],
      ["fold", 7],
    ])
  })

  it("does not fold a run that would hide fewer lines than minFold", () => {
    const segments = foldContext([added, ...context(9), added])
    expect(segments).toEqual([{ type: "lines", lines: [added, ...context(9), added] }])
  })
})

describe("splitRows", () => {
  it("faces removed lines with the added lines that follow, and the longer run with blanks", () => {
    const removed = (n: number): DiffLine => ({
      kind: "removed",
      text: `-${n}`,
      oldLine: n,
      newLine: null,
    })
    const plus = (n: number): DiffLine => ({
      kind: "added",
      text: `+${n}`,
      oldLine: null,
      newLine: n,
    })
    const [same] = context(1)
    const rows = splitRows([same as DiffLine, removed(2), removed(3), plus(2)])
    expect(rows.map((row) => [row.left?.text ?? null, row.right?.text ?? null])).toEqual([
      ["line 1", "line 1"],
      ["-2", "+2"],
      ["-3", null],
    ])
  })
})
