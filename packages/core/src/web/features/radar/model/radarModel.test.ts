import type { Collision, RadarState } from "@daive/sdk/contracts"
import { describe, expect, it } from "vitest"
import {
  allTold,
  blockAfter,
  CLEARED_SHOWN_MS,
  chipOf,
  countsOf,
  linesOf,
  NO_MEMORY,
  othersOf,
  proposedKeeper,
  rememberedWith,
  sameChip,
  visibleCode,
} from "./radarModel.ts"

const collision = (id: string, a: ReadonlyArray<string>, b: ReadonlyArray<string>): Collision => ({
  id,
  workspace: "api",
  a: { folder: `/w/${id}-a`, branch: "fix", sessions: a },
  b: { folder: `/w/${id}-b`, branch: "sso", sessions: b },
  base: "abc",
  files: [
    {
      path: "src/session.ts",
      kind: "content",
      blocks: [
        { a: { line: 41, lines: 3 }, b: { line: 44, lines: 2 }, bothAdded: false },
        { a: { line: 90, lines: 1 }, b: { line: 92, lines: 1 }, bothAdded: true },
      ],
      moreBlocks: 0,
    },
  ],
  moreFiles: 1,
  since: 1,
  checkedAt: 2,
  seen: "seen",
  told: null,
})

const stateOf = (...collisions: ReadonlyArray<Collision>): RadarState => ({
  status: { _tag: "On" },
  folders: [],
  leftOut: [],
  collisions,
})

describe("the radar's chips and card", () => {
  it("gives a session the other side of each collision it is on", () => {
    const state = stateOf(collision("c1", ["s1"], ["s2", "s3"]), collision("c2", ["s4"], ["s1"]))
    const chip = chipOf(state, "s1")
    expect(chip?.clashes.map((clash) => [clash.id, clash.side, clash.others])).toEqual([
      ["c1", "a", ["s2", "s3"]],
      ["c2", "b", ["s4"]],
    ])
    expect(chip === null ? [] : othersOf(chip)).toEqual(["s2", "s4"])
    expect(chip !== null && allTold(chip)).toBe(false)
    expect(chipOf(state, "s9")).toBeNull()
  })

  it("keeps a chip the same when only the time of the check moved", () => {
    const first = chipOf(stateOf(collision("c1", ["s1"], ["s2"])), "s1")
    const later = chipOf(stateOf({ ...collision("c1", ["s1"], ["s2"]), checkedAt: 99 }), "s1")
    expect(sameChip(first, later)).toBe(true)
  })

  it("remembers for a minute that a session no longer clashes", () => {
    const clashing = rememberedWith(NO_MEMORY, stateOf(collision("c1", ["s1"], ["s2"])), 0)
    const ended = rememberedWith(clashing, stateOf(), 1_000)
    expect(ended.ended.get("s1")).toBe(1_000)
    expect(rememberedWith(ended, stateOf(), 1_000 + CLEARED_SHOWN_MS).ended.has("s1")).toBe(false)
    const again = rememberedWith(ended, stateOf(collision("c1", ["s1"], ["s2"])), 2_000)
    expect(again.ended.has("s1")).toBe(false)
  })

  it("counts the files, the blocks and those where both only added", () => {
    expect(countsOf(collision("c1", ["s1"], ["s2"]))).toEqual({ files: 2, blocks: 2, bothAdded: 1 })
    expect(linesOf({ line: 41, lines: 3 })).toBe("41–43")
    expect(linesOf({ line: 7, lines: 1 })).toBe("7")
    expect(linesOf({ line: null, lines: 2 })).toBeNull()
  })
})

describe("Tell both on the card", () => {
  it("proposes the side whose session was opened first", () => {
    expect(proposedKeeper(10, 20)).toBe("a")
    expect(proposedKeeper(20, 10)).toBe("b")
    expect(proposedKeeper(10, 10)).toBe("a")
    expect(proposedKeeper(undefined, 10)).toBe("a")
  })

  it("moves from block to block, held within them", () => {
    expect(blockAfter(null, 1, 3)).toBe(0)
    expect(blockAfter(null, -1, 3)).toBe(2)
    expect(blockAfter(2, 1, 3)).toBe(2)
    expect(blockAfter(0, -1, 3)).toBe(0)
    expect(blockAfter(null, 1, 0)).toBeNull()
  })

  it("makes control characters of code visible, tabs and line ends kept", () => {
    expect(visibleCode("a\tb\n\u001b[31mc\u0000")).toBe("a\tb\n\\u001b[31mc\\u0000")
  })
})
