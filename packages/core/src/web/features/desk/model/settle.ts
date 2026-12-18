/**
 * The order the desk shows, settled under the line I opened: what the server ranks moves around
 * it, never under my cursor. Pure.
 */

/** The order to show, by id, and how many new lines wait above the one open. */
export interface Settled {
  readonly order: ReadonlyArray<string>
  /** The new lines that would rank above the line open: not shown until I close it or type `u`. */
  readonly above: number
}

/**
 * The order to show after the server ranked `ranked`, the desk showing `shown` with the line
 * `anchor` open (`null`: none). With no line open, the server's order. With one: the lines above
 * it keep their order, less those gone; the new ones that rank above it are held back and counted
 * in `above`; the line open keeps its place even once gone from `ranked` (it says it no longer
 * waits); the rest follows `ranked`. So `order.length + above` is `ranked.length`, plus one while
 * the line open is gone.
 */
export const settle = (
  shown: ReadonlyArray<string>,
  ranked: ReadonlyArray<string>,
  anchor: string | null,
): Settled => {
  const at = anchor === null ? -1 : shown.indexOf(anchor)
  if (anchor === null || at === -1) return { order: ranked, above: 0 }
  const now = new Set(ranked)
  const before = new Set(shown)
  // Where the line open ranks now; gone, where the first line shown after it still ranks.
  const ranksAt = (() => {
    const own = ranked.indexOf(anchor)
    if (own !== -1) return own
    const after = shown.slice(at + 1).find((id) => now.has(id))
    return after === undefined ? ranked.length : ranked.indexOf(after)
  })()
  const kept = shown.slice(0, at).filter((id) => now.has(id))
  const held = ranked.filter((id, index) => index < ranksAt && !before.has(id))
  const placed = new Set([...kept, ...held, anchor])
  const rest = ranked.filter((id) => !placed.has(id))
  return { order: [...kept, anchor, ...rest], above: held.length }
}
