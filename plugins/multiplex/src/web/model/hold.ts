/** A press this long or longer is a hold: its release gives the wall back as it was. */
export const HELD_MS = 250

/**
 * A digit (or Space) on the wall, as a machine:
 * - `Free`: nothing pressed, and the last press, if any, gave back what was before it;
 * - `Kept`: the last press was typed (shorter than `HELD_MS`) or `Enter` came during it: its tile
 *   stays open, and its field takes the cursor;
 * - `Held`: a key is down since `since`; `before` is what its release gives back when it was held.
 */
export type Hold =
  | { readonly _tag: "Free" }
  | { readonly _tag: "Kept" }
  | {
      readonly _tag: "Held"
      readonly since: number
      /** `Enter` came during the press: its tile stays, whatever the length of the press. */
      readonly enter: boolean
      readonly before: Rest
    }

/** A state with no key held. */
export type Rest = Extract<Hold, { readonly _tag: "Free" | "Kept" }>

/** `lost` is a press that ended without its key coming up (the window lost the focus): a long one. */
export type HoldEvent = "down" | "up" | "enter" | "lost"

export const FREE: Rest = { _tag: "Free" }
export const KEPT: Rest = { _tag: "Kept" }

/**
 * How the press under way ends on `event` at `at`: `kept` (typed, or `Enter` came during it),
 * `back` (held, or lost: what was before comes back), `null` when it does not end there. Pure.
 */
export const releaseOf = (state: Hold, event: HoldEvent, at: number): "kept" | "back" | null => {
  if (state._tag !== "Held" || event === "down" || event === "enter") return null
  if (state.enter) return "kept"
  return event === "up" && at - state.since < HELD_MS ? "kept" : "back"
}

/**
 * The next state. A `down` while a key is held (the key repeating, a second digit) changes
 * nothing; `up`, `enter` and `lost` with nothing held change nothing either. Time is `at`. Pure.
 */
export const hold = (state: Hold, event: HoldEvent, at: number): Hold => {
  if (state._tag !== "Held") {
    return event === "down" ? { _tag: "Held", since: at, enter: false, before: state } : state
  }
  if (event === "enter") return state.enter ? state : { ...state, enter: true }
  const end = releaseOf(state, event, at)
  return end === null ? state : end === "kept" ? KEPT : state.before
}

/** Whether a key is held. */
export const isHeld = (state: Hold): state is Extract<Hold, { readonly _tag: "Held" }> =>
  state._tag === "Held"
