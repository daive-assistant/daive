/**
 * What the frame of a target list says of how many rows it shows: never
 * that a list is whole when it is not.
 */
export type ShownCap =
  /** Every row is shown: nothing to say. */
  | { readonly kind: "all"; readonly count: number }
  /** The source has more than was read: "500 of 812 shown". */
  | { readonly kind: "capped"; readonly shown: number; readonly total: number }
  /** The source did not say its total and the cap was reached: "First 500 shown". */
  | { readonly kind: "atLeast"; readonly shown: number }
  /** A text filter narrows the rows read: "3 of 500". */
  | { readonly kind: "matches"; readonly count: number; readonly of: number }

export interface ShownCapInput {
  /** The rows read from the source. */
  readonly loaded: number
  /** What the source says it holds; null when it does not say. */
  readonly total: number | null
  /** The most the source is asked for (`View.list`'s cap, 500). */
  readonly cap?: number | undefined
  /** The rows left by the text filter; null without a filter. */
  readonly matching?: number | null | undefined
}

export const shownCapOf = ({ loaded, total, cap, matching = null }: ShownCapInput): ShownCap => {
  if (matching !== null) return { kind: "matches", count: matching, of: loaded }
  if (total !== null && total > loaded) return { kind: "capped", shown: loaded, total }
  if (total === null && cap !== undefined && loaded >= cap)
    return { kind: "atLeast", shown: loaded }
  return { kind: "all", count: loaded }
}
