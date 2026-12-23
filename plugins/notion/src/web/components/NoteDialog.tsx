import { useAtomSet } from "@effect/atom-react"
import { Atom } from "effect/reactivity"
import type { ReactNode } from "react"

/**
 * A note to my notes database, written from any page. A place for now: what opens it (the header
 * of the list, the palette) sets `noteDialogAtom`, and `NoteOverlay` is mounted over every page.
 */

/** The note being written: a draft by its id, or a new one (`draft: null`); `null`: closed. */
export const noteDialogAtom = Atom.make<{ readonly draft: string | null } | null>(null).pipe(
  Atom.keepAlive,
)

/** `New note`. */
export const useNewNote = (): (() => void) => {
  const open = useAtomSet(noteDialogAtom)
  return () => open({ draft: null })
}

/** The dialog, over whichever page is shown. */
export const NoteOverlay = (): ReactNode => null
