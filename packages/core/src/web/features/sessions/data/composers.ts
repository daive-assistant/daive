import { type AppComposer, currentRoute } from "@daive/sdk/web"
import { Atom, type AtomRegistry } from "effect/reactivity"
import {
  type Caret,
  type ComposerPresence,
  canInsert,
  currentComposerOf,
  type InsertedMark,
  insertAt,
} from "../model/composerModel.ts"
import { composerTextAtom } from "./sessions.ts"

/**
 * The composers of the page, for `Host.composer`: which are on the page (or left it a moment
 * ago), which had the focus last, where their caret is, and what a plugin put in them. A composer
 * is known by the key of its text (`composerTextAtom`): the session's id, most of the time.
 */

/** Where the caret of a composer was last, kept while the field has no focus. */
export const composerCaretAtom = Atom.family((_key: string) =>
  Atom.make<Caret | null>(null).pipe(Atom.keepAlive),
)

/** What a plugin put in a composer, until I type in it; `null` otherwise. */
export const composerInsertedAtom = Atom.family((_key: string) =>
  Atom.make<InsertedMark | null>(null).pipe(Atom.keepAlive),
)

const presences = new Map<string, ComposerPresence>()
const fields = new Map<string, Set<HTMLTextAreaElement>>()
let lastFocused: string | null = null
let stamps = 0

/** The field of the composer `key` is on the page until the returned function is called. */
export const mountComposer = (key: string, field: HTMLTextAreaElement): (() => void) => {
  const now = presences.get(key)
  presences.set(key, { mounted: (now?.mounted ?? 0) + 1, leftAt: null })
  const own = fields.get(key) ?? new Set()
  own.add(field)
  fields.set(key, own)
  return () => {
    own.delete(field)
    const left = presences.get(key)
    const mounted = Math.max(0, (left?.mounted ?? 1) - 1)
    presences.set(key, { mounted, leftAt: mounted === 0 ? Date.now() : null })
  }
}

/** The composer `key` took the focus: it is the current one while it stays on the page. */
export const composerFocused = (key: string): void => {
  lastFocused = key
}

const focusComposer = (key: string): boolean => {
  const field = [...(fields.get(key) ?? [])].findLast((one) => one.isConnected && !one.disabled)
  if (field === undefined) return false
  field.focus()
  return true
}

/**
 * The app's composers in `registry` (`AppHost.composer`): `insert` writes where the caret is and
 * marks who did, never sends; only into a composer on the page or that left it less than two
 * minutes ago.
 */
export const makeAppComposer = (
  registry: AtomRegistry.AtomRegistry,
  now: () => number = Date.now,
): AppComposer => ({
  insert: (plugin, session, text, options) => {
    if (text === "" || !canInsert(presences.get(session), now())) return false
    const before = registry.get(composerTextAtom(session))
    const next = insertAt(before, registry.get(composerCaretAtom(session)), text)
    const earlier = registry.get(composerInsertedAtom(session))
    registry.set(composerTextAtom(session), next.text)
    registry.set(composerCaretAtom(session), { start: next.caret, end: next.caret })
    registry.set(composerInsertedAtom(session), {
      plugin,
      // `Undo` goes back to what I had written, before every insertion I did not type over.
      before: earlier?.before ?? before,
      caret: next.caret,
      stamp: ++stamps,
    })
    if (options?.focus === true) focusComposer(session)
    return true
  },
  focus: focusComposer,
  current: () => currentComposerOf(lastFocused, (key) => presences.get(key), currentRoute()),
})
