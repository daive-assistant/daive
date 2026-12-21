import { Atom } from "effect/reactivity"
import {
  type ItemCounts,
  type ItemRow,
  type ItemState,
  type ItemsShown,
  itemCountsOf,
  itemOrderOf,
  itemRowsOf,
  itemStatesOf,
  sameCounts,
  sameItemRow,
  sameOrder,
  sameStates,
} from "../model/items.ts"
import type { RunHeads } from "./runs.ts"

/** What the list of an `each`'s items reads: each row on its own, their order, their counts. */
export interface ItemAtoms {
  /** One row: it changes only when its item does, so a finished line is never drawn again. */
  readonly row: (index: number) => Atom.Atom<ItemRow>
  /** The indices the list shows, in its order; the same array while they do not move. */
  readonly order: (shown: ItemsShown) => Atom.Atom<ReadonlyArray<number>>
  readonly counts: Atom.Atom<ItemCounts>
  /** The state of every item, by index (the bar); the same array while none moves. */
  readonly states: Atom.Atom<ReadonlyArray<ItemState>>
}

const EMPTY: RunHeads = new Map()

/**
 * The atoms of the items of the `each` whose key is `each`, `total` of them, from `heads` (the
 * heads of its run, `runHeadsAtom`). Each row is an atom of its own whose value changes only when
 * its item's heads do: a list that draws one row per atom redraws only the rows that moved.
 */
export const makeItemAtoms = (
  heads: Atom.Atom<RunHeads | null>,
  each: string,
  total: number,
): ItemAtoms => {
  let held: ReadonlyArray<ItemRow> = []
  const rows = Atom.make((get) => {
    held = itemRowsOf(each, total, get(heads) ?? EMPTY, held)
    return held
  })
  const row = Atom.family((index: number) =>
    Atom.make(
      (get): ItemRow =>
        get(rows)[index] ?? {
          index,
          state: "pending",
          error: null,
          detail: null,
          run: null,
          key: null,
        },
    ).pipe(Atom.withEquality(sameItemRow)),
  )
  const order = Atom.family((shown: ItemsShown) =>
    Atom.make((get) => itemOrderOf(get(rows), shown)).pipe(Atom.withEquality(sameOrder)),
  )
  const counts = Atom.make((get) => itemCountsOf(get(rows))).pipe(Atom.withEquality(sameCounts))
  const states = Atom.make((get) => itemStatesOf(get(rows))).pipe(Atom.withEquality(sameStates))
  return { row, order, counts, states }
}
