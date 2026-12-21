import { RADAR_LIMITS } from "@daive/sdk/contracts"
import { describe, expect, it } from "vitest"
import { blocksOf, boundedText, rawBlocksOf } from "../../../src/server/radar/domain/blocks.ts"

const A = "2fa2ca5470ca53bf1c40d8bb766fea47de54ea64"
const B = "f75428c916e7fbff5da9030a40137d5ae19da42b"
const BASE = "76f2d37d6bb55bfbd218309b8193465e9bc51d8b"

const lines = (...all: ReadonlyArray<string>) => `${all.join("\n")}\n`

/** A merged file with one block of each part, as git writes it in diff3. */
const block = (
  a: ReadonlyArray<string>,
  base: ReadonlyArray<string> | null,
  b: ReadonlyArray<string>,
) => [
  `<<<<<<< ${A}`,
  ...a,
  ...(base === null ? [] : [`||||||| ${BASE}`, ...base]),
  "=======",
  ...b,
  `>>>>>>> ${B}`,
]

describe("the blocks of a merged file", () => {
  it("reads the three parts and places each side in its file", () => {
    const merged = lines("a", ...block(["B1"], ["b"], ["B2"]), "c", "d")
    const { blocks, moreBlocks } = blocksOf({
      merged,
      treeA: A,
      treeB: B,
      fileA: lines("a", "B1", "c", "d"),
      fileB: lines("zero", "a", "B2", "c", "d"),
      withBase: true,
    })
    expect(moreBlocks).toBe(0)
    expect(blocks).toHaveLength(1)
    expect(blocks[0]?.a).toEqual({ line: 2, lines: 1 })
    expect(blocks[0]?.b).toEqual({ line: 3, lines: 1 })
    expect(blocks[0]?.bothAdded).toBe(false)
    expect(blocks[0]?.text.base).toEqual({ text: "b", cut: false })
  })

  it("marks a block where both only added, in a file the base has", () => {
    const merged = lines("x", ...block(["A"], [], ["B"]))
    const added = blocksOf({
      merged,
      treeA: A,
      treeB: B,
      fileA: lines("x", "A"),
      fileB: lines("x", "B"),
      withBase: true,
    })
    expect(added.blocks[0]?.bothAdded).toBe(true)
  })

  it("never marks so a file created on both sides", () => {
    const merged = lines(...block(["new a"], [], ["new b"]))
    const created = blocksOf({
      merged,
      treeA: A,
      treeB: B,
      fileA: lines("new a"),
      fileB: lines("new b"),
      withBase: false,
    })
    expect(created.blocks[0]?.bothAdded).toBe(false)
  })

  it("is not fooled by markers the file already held", () => {
    const merged = lines(
      "<<<<<<< HEAD",
      "mine",
      "=======",
      "theirs",
      ">>>>>>> other",
      ...block(["x"], ["y"], ["z"]),
    )
    expect(rawBlocksOf(merged, A, B)).toEqual([{ a: ["x"], base: ["y"], b: ["z"] }])
  })

  it("reads CRLF lines", () => {
    const merged = block(["one"], ["base"], ["two"])
      .map((line) => `${line}\r`)
      .join("\n")
    const { blocks } = blocksOf({
      merged,
      treeA: A,
      treeB: B,
      fileA: "zero\r\none\r\n",
      fileB: "two\r\n",
      withBase: true,
    })
    expect(blocks[0]?.a.line).toBe(2)
    expect(blocks[0]?.b.line).toBe(1)
  })

  it("places a block after the one before it, and says when it cannot", () => {
    const merged = lines(
      ...block(["same"], ["b1"], ["x"]),
      "mid",
      ...block(["same"], ["b2"], ["y"]),
    )
    const { blocks } = blocksOf({
      merged,
      treeA: A,
      treeB: B,
      fileA: lines("same", "mid", "same"),
      fileB: lines("x", "mid"),
      withBase: true,
    })
    expect(blocks.map((one) => one.a.line)).toEqual([1, 3])
    expect(blocks.map((one) => one.b.line)).toEqual([1, null])
  })

  it("keeps at most ten blocks, the rest counted", () => {
    const merged = lines(
      ...Array.from({ length: 13 }, (_, at) => [
        ...block([`a${at}`], [`b${at}`], [`c${at}`]),
        "sep",
      ]).flat(),
    )
    const { blocks, moreBlocks } = blocksOf({
      merged,
      treeA: A,
      treeB: B,
      fileA: null,
      fileB: null,
      withBase: true,
    })
    expect(blocks).toHaveLength(RADAR_LIMITS.blocksPerFile)
    expect(moreBlocks).toBe(3)
    expect(blocks[0]?.a).toEqual({ line: null, lines: 1 })
  })

  it("bounds a side's text by lines and by bytes", () => {
    const many = boundedText(Array.from({ length: 50 }, (_, at) => `line ${at}`))
    expect(many.cut).toBe(true)
    expect(many.text.split("\n")).toHaveLength(RADAR_LIMITS.blockLines)
    const wide = boundedText(["x".repeat(3_000)])
    expect(wide).toEqual({ text: "", cut: true })
  })
})
