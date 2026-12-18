import type { SessionEntry, SessionTaskThread } from "@daive/sdk/contracts"

/**
 * What the page holds of a subagent's thread (`WatchSessionTask`): its entries from `earlier` on,
 * `earlier` being how many came before the first one held and are never sent. Pure.
 */
export interface HeldThread {
  readonly entries: ReadonlyArray<SessionEntry>
  readonly earlier: number
}

/** Nothing read yet. */
export const emptyThread: HeldThread = { entries: [], earlier: 0 }

/**
 * `held` once `change` came: `change.entries` replaces everything from the absolute index
 * `change.from` on, as 04 says. A change that starts at its own `earlier` replaces it all (the
 * first of a stream, after a reconnection); one that starts past what is held, or before it,
 * leaves a gap the page cannot fill, so it starts again from `change.from`. What fell out of the
 * server's window (`change.earlier` grew) falls out here too.
 */
export const threadAfter = (held: HeldThread, change: SessionTaskThread): HeldThread => {
  if (change.from <= change.earlier) {
    return { entries: change.entries, earlier: change.earlier }
  }
  const end = held.earlier + held.entries.length
  if (change.from < held.earlier || change.from > end) {
    return { entries: change.entries, earlier: change.from }
  }
  const earlier = Math.max(held.earlier, change.earlier)
  const kept = held.entries.slice(earlier - held.earlier, change.from - held.earlier)
  return { entries: [...kept, ...change.entries], earlier }
}
