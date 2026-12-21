import { describe, expect, it } from "vitest"
import { BlockAnchor } from "./Annotation.ts"
import { blockAnchorFields, followBlock, planBlocksOf, planPartsOf } from "./planBlocks.ts"
import { reviewHeaderOf, reviewMessageOf } from "./ReviewMessage.ts"

const PLAN = [
  "1. Read `total` and its tests.",
  "2. Round once, after VAT.",
  "3. Run `pnpm test billing`.",
]

describe("planBlocksOf", () => {
  it("cuts a body into paragraphs, items, headings and fences", () => {
    const body = [
      "Some context.",
      "On two lines.",
      "",
      "### Steps",
      "1. Read the code.",
      "   Its tests too.",
      "   - a nested item",
      "2. Fix it.",
      "",
      "```ts",
      "const a = 1",
      "",
      "const b = 2",
      "```",
      "- last",
    ].join("\n")
    expect(planBlocksOf(body)).toEqual([
      "Some context.\nOn two lines.",
      "### Steps",
      "1. Read the code.\n   Its tests too.\n   - a nested item",
      "2. Fix it.",
      "```ts\nconst a = 1\n\nconst b = 2\n```",
      "- last",
    ])
  })

  it("keeps an unclosed fence to the end, and gives nothing for a blank body", () => {
    expect(planBlocksOf("~~~\nx\n\ny")).toEqual(["~~~\nx\n\ny"])
    expect(planBlocksOf("\n\n  \n")).toEqual([])
  })

  it("cuts the body the card shows, below the plan's title", () => {
    const { body } = planPartsOf(["## Plan", "", ...PLAN].join("\n"))
    expect(planBlocksOf(body)).toEqual(PLAN)
  })
})

describe("followBlock", () => {
  const anchor = (blocks: ReadonlyArray<string>, index: number) =>
    blockAnchorFields("req", blocks, index)

  it("finds a block at its place, or moved and renumbered", () => {
    expect(followBlock(anchor(PLAN, 1), PLAN)).toEqual({
      _tag: "Here",
      start: 2,
      end: 2,
      near: false,
    })
    const inserted = [
      PLAN[0] ?? "",
      "2. Write the test first.",
      "3. Round once, after VAT.",
      "4. Run `pnpm test billing`.",
    ]
    expect(followBlock(anchor(PLAN, 1), inserted)).toEqual({
      _tag: "Here",
      start: 3,
      end: 3,
      near: true,
    })
    expect(followBlock(anchor(PLAN, 2), inserted)).toEqual({
      _tag: "Here",
      start: 4,
      end: 4,
      near: false,
    })
  })

  it("finds a block reflowed, ignoring spaces", () => {
    const reflowed = [PLAN[0] ?? "", "2. Round once,\n   after VAT.", PLAN[2] ?? ""]
    expect(followBlock(anchor(PLAN, 1), reflowed)).toMatchObject({ _tag: "Here", start: 2 })
  })

  it("says what took the place of a block rewritten", () => {
    const rewritten = [PLAN[0] ?? "", "2. Round each line, then add VAT.", PLAN[2] ?? ""]
    expect(followBlock(anchor(PLAN, 1), rewritten)).toEqual({
      _tag: "Changed",
      start: 2,
      end: 2,
      now: ["2. Round each line, then add VAT."],
    })
  })

  it("says gone when the neighbours now touch, or nothing is found", () => {
    expect(followBlock(anchor(PLAN, 1), [PLAN[0] ?? "", PLAN[2] ?? ""])).toEqual({ _tag: "Gone" })
    expect(followBlock(anchor(PLAN, 1), ["Something else entirely."])).toEqual({ _tag: "Gone" })
  })

  it("takes the copy whose neighbours are the anchor's, and trusts no short block alone", () => {
    const twice = ["Intro.", "Check.", "Middle.", "Check.", "End."]
    expect(followBlock(anchor(twice, 3), twice)).toMatchObject({ _tag: "Here", start: 4 })
    const short = ["A long first block.", "ok", "A long last block."]
    expect(followBlock(anchor(short, 1), ["ok", "Unrelated."])).toEqual({ _tag: "Gone" })
  })
})

describe("the message of a review of a plan", () => {
  it("quotes each block, asks for a plan again, and keeps its header", () => {
    const text = reviewMessageOf({
      id: "rv_k3x9m2q7wd",
      round: 2,
      summary: "Keep it small.",
      kind: "plan",
      notes: [
        {
          n: 1,
          note: {
            anchor: new BlockAnchor(blockAnchorFields("req", PLAN, 1)),
            body: "Write the failing test first.",
            suggestion: null,
          },
          place: null,
        },
      ],
    })
    expect(reviewHeaderOf(text)).toEqual({ id: "rv_k3x9m2q7wd", round: 2, notes: 1, files: 0 })
    expect(text).toContain("I reviewed your plan")
    expect(text).toContain(
      "#1 (plan)\n```\n2. Round once, after VAT.\n```\nWrite the failing test first.",
    )
    expect(text).toContain("Overall: Keep it small.")
    expect(text.endsWith("</review>")).toBe(true)
  })
})
