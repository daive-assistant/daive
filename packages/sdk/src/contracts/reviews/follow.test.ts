import { describe, expect, it } from "vitest"
import { type FollowedLines, followLines, linesOfText } from "./follow.ts"

const FILE = [
  "export const total = (lines) => {",
  "  const net = sum(lines)",
  "  const cents = Math.round(net * 1.2)",
  "  return cents",
  "}",
  "",
  "export const VAT = 0.2",
]

/** A note on line `start` of `FILE` (new side), quoting `size` lines with three of context. */
const on = (start: number, size = 1, file: ReadonlyArray<string> = FILE): FollowedLines => ({
  side: "new",
  start,
  end: start + size - 1,
  quote: file.slice(start - 1, start - 1 + size),
  before: file.slice(Math.max(0, start - 4), start - 1),
  after: file.slice(start - 1 + size, start - 1 + size + 3),
})

describe("following a note's lines", () => {
  it("finds them at their place", () => {
    expect(followLines(on(3), FILE)).toEqual({ _tag: "Here", start: 3, end: 3, near: false })
  })

  it("finds them moved, the context with them", () => {
    const moved = ["// a header", "// another", ...FILE]
    expect(followLines(on(3), moved)).toEqual({ _tag: "Here", start: 5, end: 5, near: false })
  })

  it("takes the closest of two copies", () => {
    const twice = [...FILE, ...FILE]
    expect(followLines(on(10, 1, twice), twice)).toMatchObject({ _tag: "Here", start: 10 })
    expect(followLines(on(3, 1, twice), twice)).toMatchObject({ _tag: "Here", start: 3 })
  })

  it("finds them reindented", () => {
    const indented = FILE.map((line) => `  ${line}`)
    expect(followLines(on(3), indented)).toMatchObject({ _tag: "Here", start: 3, end: 3 })
  })

  it("says changed with the lines between their context", () => {
    const changed = [...FILE]
    changed[2] = "  const cents = Math.round(net * (1 + vatOf(country)))"
    expect(followLines(on(3), changed)).toEqual({
      _tag: "Changed",
      start: 3,
      end: 3,
      now: ["  const cents = Math.round(net * (1 + vatOf(country)))"],
    })
  })

  it("says the neighbours changed when the lines stay", () => {
    const around = [...FILE]
    around[1] = "  const net = lines.reduce(add, 0)"
    expect(followLines(on(3), around)).toEqual({ _tag: "Here", start: 3, end: 3, near: true })
  })

  it("says gone when neither the lines nor their context are there", () => {
    expect(followLines(on(3), ["something else", "entirely"])).toEqual({ _tag: "Gone" })
    // The lines removed, their context joined.
    const removed = FILE.filter((_, index) => index !== 2)
    expect(followLines(on(3), removed)).toEqual({ _tag: "Gone" })
  })

  it("finds removed lines back in the file, beside their context", () => {
    const old: FollowedLines = {
      side: "old",
      start: 3,
      end: 3,
      quote: ["  const cents = Math.round(net * 1.2)"],
      before: ["  const net = sum(lines)"],
      after: ["  return cents"],
    }
    expect(followLines(old, FILE)).toEqual({ _tag: "Back", start: 3, end: 3 })
    const without = FILE.filter((_, index) => index !== 2)
    expect(followLines(old, without)).toEqual({ _tag: "Here", start: 3, end: 3, near: false })
    // The same line elsewhere, away from its context, is not it coming back.
    const elsewhere = [...without, "  const cents = Math.round(net * 1.2)"]
    expect(followLines(old, elsewhere)).toMatchObject({ _tag: "Here" })
  })

  it("reads a CRLF file as the same lines", () => {
    const crlf = linesOfText(`${FILE.join("\r\n")}\r\n`)
    expect(crlf).toEqual(FILE)
    expect(followLines(on(3), crlf)).toEqual({ _tag: "Here", start: 3, end: 3, near: false })
  })

  it("finds nothing in an empty file", () => {
    expect(linesOfText("")).toEqual([])
    expect(followLines(on(3), linesOfText(""))).toEqual({ _tag: "Gone" })
  })

  it("finds a quote at the end of the file", () => {
    expect(followLines(on(7), FILE)).toEqual({ _tag: "Here", start: 7, end: 7, near: false })
    expect(followLines(on(6, 2), FILE)).toEqual({ _tag: "Here", start: 6, end: 7, near: false })
  })

  it("never takes a lone brace for its line", () => {
    const brace = on(5)
    // Elsewhere, away from its context: not it.
    const other = ["function a() {", "  run()", "}", "function b() {", "  go()", "}"]
    expect(followLines(brace, other)).toMatchObject({ _tag: "Gone" })
    // Beside its context: it.
    expect(followLines(brace, ["// moved", ...FILE])).toMatchObject({ _tag: "Here", start: 6 })
  })
})
