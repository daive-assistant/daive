/**
 * What a plugin may do with a composer (`Host.composer`), the pure part: where its text goes,
 * which composer may take it, and which session is "current". Pure.
 */

/** How long a composer that left the page may still take an insertion. */
export const INSERT_WITHIN_MS = 2 * 60 * 1000

/** Where the caret is in a field: a selection from `start` to `end`, the same for a caret. */
export interface Caret {
  readonly start: number
  readonly end: number
}

/**
 * `insert` put into `text` at `caret` (a selection is replaced; the end of the text without a
 * caret), a space each side when the text around has none; the caret goes after it.
 */
export const insertAt = (
  text: string,
  caret: Caret | null,
  insert: string,
): { readonly text: string; readonly caret: number } => {
  const start = clamp(caret?.start ?? text.length, text.length)
  const end = Math.max(start, clamp(caret?.end ?? text.length, text.length))
  const before = text.slice(0, start)
  const after = text.slice(end)
  const lead = before === "" || /\s$/.test(before) || /^\s/.test(insert) ? "" : " "
  const trail = after === "" || /^\s/.test(after) || /\s$/.test(insert) ? "" : " "
  const put = `${lead}${insert}${trail}`
  return { text: `${before}${put}${after}`, caret: before.length + put.length }
}

const clamp = (at: number, length: number): number => Math.min(Math.max(0, at), length)

/** A composer as the app knows it: on the page now, or when it left. */
export interface ComposerPresence {
  /** How many of its fields are mounted now (a page and a dock may show the same session). */
  readonly mounted: number
  /** When its last field left the page; `null` while one is there, or before any was. */
  readonly leftAt: number | null
}

/**
 * Whether a composer may take an insertion now: one on the page, or one that left it less than
 * two minutes ago. A session whose composer was never shown, or long ago, takes none.
 */
export const canInsert = (presence: ComposerPresence | undefined, now: number): boolean =>
  presence !== undefined &&
  (presence.mounted > 0 || (presence.leftAt !== null && now - presence.leftAt < INSERT_WITHIN_MS))

/** The session a route shows (`/sessions/<id>`, `/sessions/<id>/changes`), `null` for another page. */
export const pageSessionOf = (route: string): string | null => {
  const match = /^\/sessions\/([^/?]+)(?:\/[^/?]*)?$/.exec(route)
  if (match?.[1] === undefined) return null
  try {
    return decodeURIComponent(match[1])
  } catch {
    return null
  }
}

/**
 * The session a plugin acts on: the one whose composer had the focus last, while it is on the
 * page; else the page's session; else `null`.
 */
export const currentComposerOf = (
  lastFocused: string | null,
  presence: (session: string) => ComposerPresence | undefined,
  route: string,
): string | null => {
  if (lastFocused !== null && (presence(lastFocused)?.mounted ?? 0) > 0) return lastFocused
  return pageSessionOf(route)
}

/** What a plugin put in a composer, until I type in it: who, and the text before, for `Undo`. */
export interface InsertedMark {
  readonly plugin: string
  readonly before: string
  /** The caret after the insertion, where the field puts it. */
  readonly caret: number
  /** Each insertion its own: the field places the caret once per insertion. */
  readonly stamp: number
}
