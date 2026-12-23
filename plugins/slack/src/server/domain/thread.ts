import { type ForMe, isWaiting, type ThreadEvent, type ThreadRow } from "../../shared/index.ts"

/** What a message does to its thread's row (pure). A thread that does not concern me has none. */

/** The row after it, `null` for none; and what happened to the thread, for the events. */
export interface ThreadAfter {
  readonly row: ThreadRow | null
  readonly event: { readonly name: ThreadEvent; readonly from: string | null } | null
}

const latest = (a: string | null | undefined, b: string): string =>
  a !== null && a !== undefined && a > b ? a : b

/** A thread without a message for this long leaves the store. */
export const KEPT_MS = 14 * 24 * 60 * 60_000

export const afterWritten = (
  held: ThreadRow | undefined,
  message: {
    readonly channel: string
    readonly ts: string
    readonly from: string | null
    readonly mine: boolean
    readonly forMe: ForMe | null
    /** I started the thread. */
    readonly parentIsMe: boolean
    readonly outside: boolean
  },
): ThreadAfter => {
  const { channel, ts, from, mine, forMe, parentIsMe, outside } = message
  const before: ThreadRow = held ?? {
    channel,
    from: null,
    askedTs: null,
    answeredTs: null,
    lastTs: ts,
    wroteIn: false,
    outside,
  }
  const base: ThreadRow = {
    ...before,
    outside,
    lastTs: latest(before.lastTs, ts),
    wroteIn: before.wroteIn || mine || parentIsMe,
  }
  if (mine) {
    // Even when nobody asked yet: what asked before I wrote may be heard after.
    const row = { ...base, answeredTs: latest(base.answeredTs, ts) }
    const answers = isWaiting(before) && !isWaiting(row)
    return { row, event: answers ? { name: "answered", from: row.from } : null }
  }
  if (forMe !== null) {
    // One that comes late does not take the place of what was asked since.
    const isLast = base.askedTs === null || ts > base.askedTs
    return {
      row: isLast ? { ...base, from, askedTs: ts } : base,
      event: { name: forMe, from },
    }
  }
  return { row: held === undefined ? null : base, event: null }
}

/**
 * The row once a message of its thread is deleted: gone with the message it starts from, unless its
 * replies stay. When it is the one that asked, `asked`, an earlier one, may still wait for me.
 */
export const afterDeleted = (
  held: ThreadRow,
  deleted: { readonly ts: string; readonly startsIt: boolean; readonly repliesStay: boolean },
  asked: { readonly from: string | null; readonly ts: string } | undefined,
): ThreadRow | null => {
  if (deleted.startsIt && !deleted.repliesStay) return null
  if (held.askedTs !== deleted.ts) return held
  const row = { ...held, from: asked?.from ?? null, askedTs: asked?.ts ?? null }
  return row.askedTs !== null || row.wroteIn ? row : null
}
