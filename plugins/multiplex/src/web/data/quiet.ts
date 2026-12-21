import { Atom } from "effect/reactivity"

const NONE: ReadonlyMap<string, number> = new Map()

/**
 * The tiles at work that said nothing new for `QUIET` or more, by their id: how long, in whole
 * minutes. Written by the wall's one quiet timer (`useQuiet`).
 */
export const quietAtom = Atom.make<ReadonlyMap<string, number>>(NONE).pipe(Atom.keepAlive)

/** How long the tile `id` has been quiet, `null` while it is not: one tile redraws when it changes. */
export const quietOfAtom = Atom.family((id: string) =>
  Atom.make((get): number | null => get(quietAtom).get(id) ?? null),
)
