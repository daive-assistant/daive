import type { Told } from "@daive/sdk/contracts"

/**
 * Where a pair of folders stands, from one reading to the next. Pure.
 *
 * `Clean → Suspect → Open → Clearing → Clean`: a collision shows after two readings in a row that
 * find it, and goes after two that do not, so that a file half written never makes the chip
 * blink. `Restored` is a collision `radar.json` kept across a restart: shown again, with its
 * `since` and its `told`, as soon as one reading finds it; dropped by one that does not.
 */
export type PairState =
  | { readonly _tag: "Clean" }
  | { readonly _tag: "Suspect"; readonly since: number }
  | { readonly _tag: "Open"; readonly since: number; readonly told: Told | null }
  | { readonly _tag: "Clearing"; readonly since: number; readonly told: Told | null }
  | { readonly _tag: "Restored"; readonly since: number; readonly told: Told | null }

export const CLEAN: PairState = { _tag: "Clean" }

/** What a reading found of the pair: a clash that raises the chip, or none. */
export type Finding = "clash" | "clean"

/** What a reading did to the pair: `opened` it, `resolved` it, or nothing to tell. */
export type Change = "opened" | "resolved" | null

/**
 * The state after one reading at `at`, and what changed. A finding confirms a suspect pair only
 * `confirmAfter` milliseconds after the first one at least: two folders read one after the other
 * with the same trees are not two readings apart.
 */
export const nextPairState = (
  state: PairState,
  finding: Finding,
  at: number,
  confirmAfter = 0,
): { readonly state: PairState; readonly change: Change } => {
  switch (state._tag) {
    case "Clean":
      return finding === "clash"
        ? { state: { _tag: "Suspect", since: at }, change: null }
        : { state, change: null }
    case "Suspect":
      if (finding === "clean") return { state: CLEAN, change: null }
      return at - state.since < confirmAfter
        ? { state, change: null }
        : { state: { _tag: "Open", since: state.since, told: null }, change: "opened" }
    case "Restored":
      return finding === "clash"
        ? { state: { _tag: "Open", since: state.since, told: state.told }, change: null }
        : { state: CLEAN, change: "resolved" }
    case "Open":
      return finding === "clash"
        ? { state, change: null }
        : { state: { _tag: "Clearing", since: state.since, told: state.told }, change: null }
    case "Clearing":
      return finding === "clash"
        ? { state: { _tag: "Open", since: state.since, told: state.told }, change: null }
        : { state: CLEAN, change: "resolved" }
  }
}

/** Whether the pair shows as a collision. */
export const isShown = (state: PairState): boolean =>
  state._tag === "Open" || state._tag === "Clearing"

/** Whether the pair is known: compared even when both of its folders sleep. */
export const isKnown = (state: PairState): boolean => state._tag !== "Clean"

/** What `radar.json` keeps of the pair; `null` when nothing. */
export const keptOf = (
  state: PairState,
): { readonly since: number; readonly told: Told | null } | null =>
  state._tag === "Open" || state._tag === "Clearing" || state._tag === "Restored"
    ? { since: state.since, told: state.told }
    : null
