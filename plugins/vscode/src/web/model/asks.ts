/**
 * Where a page puts what an editor asks. Pure.
 */

/**
 * The session whose composer takes a mention: the one shown (the composer I used last) when the
 * folder's sessions hold it, else the folder's latest; `null` when the folder has none.
 */
export const sessionForMention = (
  sessions: ReadonlyArray<string>,
  shown: string | null,
): string | null => (shown !== null && sessions.includes(shown) ? shown : (sessions[0] ?? null))

/** The page of a session, at the event `seq` when given. */
export const sessionRouteOf = (session: string, seq?: number): string =>
  `/sessions/${encodeURIComponent(session)}${seq === undefined ? "" : `?at=${seq}`}`

/** Whether the page should offer to add the extension: once, at the first `⧉`, when it is missing. */
export const offersCompanion = (
  companion: "missing" | "old" | "current" | "unknown" | null,
  asked: boolean,
): "add" | "update" | null =>
  companion === "missing" && !asked ? "add" : companion === "old" && !asked ? "update" : null
