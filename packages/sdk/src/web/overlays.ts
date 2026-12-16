import { useAtomSet } from "@effect/atom-react"
import { Atom } from "effect/reactivity"
import { useCallback } from "react"

/**
 * The shell's command palette, which any page or plugin may open: the app mounts it once and
 * follows this atom.
 */

/** What the palette opens on: everything, or the commands only (`>`). */
export type PaletteOpening = "all" | "commands"

/** `null`: closed. */
export const paletteAtom = Atom.make<PaletteOpening | null>(null).pipe(Atom.keepAlive)

/** Opens the palette on `opening`. */
export const useOpenPalette = (): ((opening?: PaletteOpening) => void) => {
  const set = useAtomSet(paletteAtom)
  return useCallback((opening: PaletteOpening = "all") => set(opening), [set])
}
