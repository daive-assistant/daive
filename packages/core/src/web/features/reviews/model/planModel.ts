import type { Annotation, NotePlacement } from "@daive/sdk/contracts"

/**
 * What the card of a plan computes of my notes without React: where each is drawn, and what became
 * of the block of a note I sent on an earlier plan. Pure.
 */

/** A note on a plan, and where its block is now. */
export interface PlacedPlanNote {
  readonly note: Annotation
  readonly place: NotePlacement
}

/**
 * The notes by the block they are drawn under (0-based), and those whose block is no longer found
 * (drawn after the plan, with what they quoted).
 */
export const notesByBlock = (
  notes: ReadonlyArray<PlacedPlanNote>,
): {
  readonly byBlock: ReadonlyMap<number, ReadonlyArray<PlacedPlanNote>>
  readonly gone: ReadonlyArray<PlacedPlanNote>
} => {
  const byBlock = new Map<number, Array<PlacedPlanNote>>()
  const gone: Array<PlacedPlanNote> = []
  for (const one of notes) {
    const { place } = one
    if (place._tag === "Here" || place._tag === "Changed") {
      const list = byBlock.get(place.start - 1) ?? []
      list.push(one)
      byBlock.set(place.start - 1, list)
    } else {
      gone.push(one)
    }
  }
  return { byBlock, gone }
}

/** What became of the block of a note I sent, in the plan Claude proposes next. */
export type PlanVerdict = "untouched" | "changedAround" | "changed" | "removed"

/**
 * The verdict of a note on a plan: its block as it was (`untouched`), as it was among new
 * neighbours (`changedAround`), rewritten (`changed`), or no longer there (`removed`).
 */
export const planVerdictOf = (place: NotePlacement): PlanVerdict => {
  switch (place._tag) {
    case "Here":
      return place.near ? "changedAround" : "untouched"
    case "Changed":
      return "changed"
    default:
      return "removed"
  }
}
