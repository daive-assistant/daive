import { describe, expect, it } from "vitest"
import {
  CLEAN,
  type Finding,
  isShown,
  keptOf,
  nextPairState,
  type PairState,
} from "../../../src/server/radar/domain/pairState.ts"

/** The states and changes after each finding, from `from`. */
const walk = (from: PairState, findings: ReadonlyArray<Finding>) => {
  let state = from
  return findings.map((finding, at) => {
    const next = nextPairState(state, finding, at * 10)
    state = next.state
    return [next.state._tag, next.change]
  })
}

describe("a pair from one reading to the next", () => {
  it("opens after two findings in a row, since the first", () => {
    expect(walk(CLEAN, ["clash", "clash", "clash"])).toEqual([
      ["Suspect", null],
      ["Open", "opened"],
      ["Open", null],
    ])
    expect(nextPairState({ _tag: "Suspect", since: 7 }, "clash", 20).state).toEqual({
      _tag: "Open",
      since: 7,
      told: null,
    })
  })

  it("waits for the confirmation, never two folders read one after the other", () => {
    const suspect: PairState = { _tag: "Suspect", since: 1_000 }
    expect(nextPairState(suspect, "clash", 1_200, 5_000).state).toEqual(suspect)
    expect(nextPairState(suspect, "clash", 6_000, 5_000).state._tag).toBe("Open")
    expect(nextPairState(suspect, "clean", 1_200, 5_000).state).toEqual(CLEAN)
  })

  it("never opens on one finding alone", () => {
    expect(walk(CLEAN, ["clash", "clean", "clash", "clean"])).toEqual([
      ["Suspect", null],
      ["Clean", null],
      ["Suspect", null],
      ["Clean", null],
    ])
  })

  it("closes after two clean readings, and stays on one", () => {
    const open: PairState = { _tag: "Open", since: 1, told: null }
    expect(walk(open, ["clean", "clash", "clean", "clean"])).toEqual([
      ["Clearing", null],
      ["Open", null],
      ["Clearing", null],
      ["Clean", "resolved"],
    ])
  })

  it("shows a restored one again, its since and told kept, on one finding", () => {
    const told = { at: 5, keeps: "b" as const }
    const restored: PairState = { _tag: "Restored", since: 3, told }
    expect(isShown(restored)).toBe(false)
    expect(nextPairState(restored, "clash", 50).state).toEqual({ _tag: "Open", since: 3, told })
    expect(nextPairState(restored, "clean", 50).state).toEqual(CLEAN)
  })

  it("keeps in radar.json what shows and what waits to show", () => {
    expect(keptOf(CLEAN)).toBeNull()
    expect(keptOf({ _tag: "Suspect", since: 1 })).toBeNull()
    expect(keptOf({ _tag: "Clearing", since: 1, told: null })).toEqual({ since: 1, told: null })
  })
})
