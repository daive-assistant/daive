import { type SpaceTarget, type TargetRef, targetKey } from "@daive/sdk/contracts"

/**
 * What the stage of a space shows: one place, or two side by side. The list of what the space
 * holds, Buddy, a run, or one target. Pure.
 */

/** Which run a session and a step belong to (the desk's lookup). */
export interface RunLookup {
  readonly runOfSession: (session: string) => string | null
  readonly parentOf: (run: string) => string | null
}

/** The run at the root of `run`: the one a space lists. */
export const rootOf = (run: string, lookup: RunLookup): string => {
  let root = run
  // A tree is never that deep: a loop in what was read ends.
  for (let hops = 0; hops < 100; hops += 1) {
    const parent = lookup.parentOf(root)
    if (parent === null) return root
    root = parent
  }
  return root
}

export type Place =
  | { readonly _tag: "Board" }
  | { readonly _tag: "Buddy" }
  /** A run, or a step of one; `session` is the conversation it opens on, when one is meant. */
  | { readonly _tag: "Run"; readonly id: string; readonly session?: string }
  | { readonly _tag: "Target"; readonly target: TargetRef }

export const BOARD: Place = { _tag: "Board" }
export const BUDDY: Place = { _tag: "Buddy" }

export const placeKey = (place: Place): string =>
  place._tag === "Run"
    ? `run:${place.id}`
    : place._tag === "Target"
      ? `target:${targetKey(place.target)}`
      : place._tag

export type Side = "main" | "beside"

export interface Stage {
  readonly main: Place
  readonly beside: Place | null
  /** The pane used last: the one shown where there is room for one. */
  readonly last: Side
}

/** A space I open for the first time: what it holds, and Buddy beside. */
export const FIRST_STAGE: Stage = { main: BOARD, beside: BUDDY, last: "main" }

/** Where `place` shows now, or `null`. */
export const sideOf = (stage: Stage, place: Place): Side | null => {
  const key = placeKey(place)
  if (placeKey(stage.main) === key) return "main"
  return stage.beside !== null && placeKey(stage.beside) === key ? "beside" : null
}

/** `place` shown in the pane `side`; where it already shows, it stays, and is the one used last. */
const shownIn = (stage: Stage, place: Place, side: Side): Stage => {
  const shown = sideOf(stage, place)
  if (shown !== null) return { ...stage, [shown]: place, last: shown }
  return side === "main"
    ? { ...stage, main: place, last: "main" }
    : { ...stage, beside: place, last: "beside" }
}

/** `place` chosen in the rail: it takes the main pane, what is beside stays. */
export const showPlace = (stage: Stage, place: Place): Stage => shownIn(stage, place, "main")

/** `place` opened from the pane `from`, which stays: it takes the other one. */
export const openFrom = (stage: Stage, from: Side, place: Place): Stage =>
  shownIn(stage, place, from === "main" ? "beside" : "main")

/** The pane `side` closed: the other one takes the whole stage; the last one leaves the list. */
export const closeSide = (stage: Stage, side: Side): Stage =>
  side === "beside"
    ? { ...stage, beside: null, last: "main" }
    : { main: stage.beside ?? BOARD, beside: null, last: "main" }

/** `place` shown beside, or closed when it shows already. */
export const togglePlace = (stage: Stage, place: Place): Stage => {
  const shown = sideOf(stage, place)
  return shown === null ? shownIn(stage, place, "beside") : closeSide(stage, shown)
}

const segmentAfter = (path: string, prefix: string): string | null => {
  if (!path.startsWith(prefix)) return null
  const rest = path.slice(prefix.length).split(/[?/]/)[0] ?? ""
  try {
    return rest === "" ? null : decodeURIComponent(rest)
  } catch {
    return null
  }
}

/**
 * The place a link of Daive leads to, when it is one of this space: a run or a step of one, the
 * conversation of either, Buddy, or a target's page. So a link followed in a space stays in it. `null` for any other.
 */
export const placeOfRoute = (
  route: string,
  space: {
    readonly buddy: string | null
    readonly runs: ReadonlyArray<string>
    readonly lookup: RunLookup
    readonly targets: ReadonlyArray<SpaceTarget>
  },
): Place | null => {
  const holds = (run: string) => space.runs.includes(rootOf(run, space.lookup))
  const run = segmentAfter(route, "/runs/")
  if (run !== null) return holds(run) ? { _tag: "Run", id: run } : null
  const session = segmentAfter(route, "/sessions/")
  if (session !== null) {
    if (session === space.buddy) return BUDDY
    const holder = space.lookup.runOfSession(session)
    return holder !== null && holds(holder)
      ? { _tag: "Run", id: rootOf(holder, space.lookup), session }
      : null
  }
  const found = space.targets.find(({ target }) => target.href === route)
  return found === undefined ? null : { _tag: "Target", target: found.target.ref }
}
