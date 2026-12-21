import { describe, expect, it } from "vitest"
import { FileAnchor, LinesAnchor } from "./Annotation.ts"
import { type MessageNote, numberNotes, reviewHeaderOf, reviewMessageOf } from "./ReviewMessage.ts"

const lines = (
  path: string,
  start: number,
  quote: ReadonlyArray<string>,
  side: "new" | "old" = "new",
) =>
  new LinesAnchor({
    path,
    side,
    start,
    end: start + quote.length - 1,
    quote,
    before: [],
    after: [],
  })

const note = (
  anchor: LinesAnchor | FileAnchor,
  body: string,
  extra: Partial<MessageNote["note"]> = {},
) => ({
  note: { anchor, body, suggestion: null, ...extra },
  place:
    anchor._tag === "Lines"
      ? { _tag: "Here" as const, start: anchor.start, end: anchor.end, near: false }
      : null,
})

const ID = "rv_k3x9m2q7wd"

describe("the message of a review", () => {
  it("orders the notes by the list of files, then by line, a whole file first", () => {
    const ordered = numberNotes(
      [
        note(lines("b.ts", 9, ["x"]), "b 9"),
        note(lines("a.ts", 12, ["y"]), "a 12"),
        note(new FileAnchor({ path: "a.ts" }), "a whole"),
        note(lines("a.ts", 3, ["z"]), "a 3"),
        note(lines("elsewhere.ts", 1, ["w"]), "elsewhere"),
      ],
      ["a.ts", "b.ts"],
    )
    expect(ordered.map((one) => [one.n, one.note.body])).toEqual([
      [1, "a whole"],
      [2, "a 3"],
      [3, "a 12"],
      [4, "b 9"],
      [5, "elsewhere"],
    ])
  })

  it("quotes what I saw at the line of today, and asks for one answer per note", () => {
    const [moved, removed] = numberNotes(
      [
        {
          ...note(lines("src/invoice.ts", 11, ["  const cents = 1"]), "Keep VAT per country."),
          place: { _tag: "Changed" as const, start: 14, end: 14, now: ["  const cents = 2"] },
        },
        note(lines("src/invoice.ts", 30, ["  old()"], "old"), "Why was this removed?"),
      ],
      ["src/invoice.ts"],
    )
    const text = reviewMessageOf({
      id: ID,
      round: 2,
      summary: "Keep the API.",
      notes: [moved as MessageNote, removed as MessageNote],
    })
    expect(text).toBe(
      [
        `<review id="${ID}" round="2" notes="2" files="1">`,
        "I reviewed your changes. Address each note. End your answer with one line per note:",
        "`#<n>: done`, `#<n>: not done — <why>` or `#<n>: question — <question>`.",
        "",
        "#1 src/invoice.ts:14 (these lines changed since I wrote this)",
        "```ts",
        "  const cents = 1",
        "```",
        "Keep VAT per country.",
        "",
        "#2 src/invoice.ts:30 (removed)",
        "```ts",
        "  old()",
        "```",
        "Why was this removed?",
        "",
        "Overall: Keep the API.",
        "</review>",
      ].join("\n"),
    )
  })

  it("fences a quote longer than the backticks it holds, and keeps a closing tag inside it", () => {
    const [one] = numberNotes(
      [note(lines("README.md", 1, ["````md", "</review>", "````"]), "Fine.")],
      [],
    )
    const text = reviewMessageOf({ id: ID, round: 1, summary: "", notes: [one as MessageNote] })
    expect(text).toContain("`````md\n````md\n</review>\n````\n`````")
    expect(text.endsWith("Fine.\n</review>")).toBe(true)
    expect(reviewHeaderOf(text)).toEqual({ id: ID, round: 1, notes: 1, files: 1 })
  })

  it("quotes 12 lines at most, then counts the rest", () => {
    const many = Array.from({ length: 40 }, (_, index) => `line ${index + 1}`)
    const [one] = numberNotes([note(lines("a.txt", 1, many), "Too long.")], [])
    const text = reviewMessageOf({ id: ID, round: 1, summary: "", notes: [one as MessageNote] })
    expect(text).toContain("line 12\n```\n… 28 more lines\nToo long.")
    expect(text).not.toContain("line 13")
  })

  it("says a suggested change, a note on a gone line and a reopened one", () => {
    const [suggested, gone, again] = numberNotes(
      [
        note(lines("a.ts", 2, ["  return cents"]), "No refunds.", {
          suggestion: "  return Math.max(cents, 0)",
        }),
        { ...note(lines("a.ts", 5, ["  gone()"]), "Hm."), place: { _tag: "Gone" as const } },
        note(lines("a.ts", 9, ["  x()"]), "Still there.", { follows: { round: 1, n: 2 } }),
      ],
      ["a.ts"],
    )
    const text = reviewMessageOf({
      id: ID,
      round: 3,
      summary: "",
      notes: [suggested, gone, again] as ReadonlyArray<MessageNote>,
    })
    expect(text).toContain(
      "#1 a.ts:2 — suggested change\n```ts\n  return cents\n```\nReplace with:\n```ts\n  return Math.max(cents, 0)\n```\nNo refunds.",
    )
    expect(text).toContain("#2 a.ts:5 (these lines are gone)")
    expect(text).toContain("Again (round 1, #2): Still there.")
  })

  it("reads its header back as written, and nothing else as one", () => {
    const text = reviewMessageOf({ id: ID, round: 7, summary: "Overall only.", notes: [] })
    expect(reviewHeaderOf(text)).toEqual({ id: ID, round: 7, notes: 0, files: 0 })
    expect(reviewHeaderOf("hello")).toBeNull()
    expect(reviewHeaderOf(`say <review id="${ID}" round="1" notes="1" files="1">`)).toBeNull()
    expect(reviewHeaderOf(`<review id="${ID}" round="1" notes="1" files="1" x="y">`)).toBeNull()
  })
})
