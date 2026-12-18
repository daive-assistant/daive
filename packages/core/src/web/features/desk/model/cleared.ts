import type { AttentionItem, Text } from "@daive/sdk/contracts"

/** How many things "Just cleared" keeps. */
export const CLEARED_KEPT = 5

/** What I did to a line to clear it from the desk. */
export type ClearedHow =
  | "answered"
  | "started"
  | "resumed"
  | "replied"
  | "dismissed"
  | "read"
  | "hidden"

/** One thing I settled from the desk: what it was, what I did, when, and where to see it. */
export interface Cleared {
  readonly id: string
  readonly title: Text
  readonly how: ClearedHow
  readonly at: number
  readonly href: string
}

/** What my answer to `item` did: a go-ahead started it, a broken one resumed, a result replied to. */
export const answeredHowOf = (item: AttentionItem): ClearedHow =>
  item.tier === "approve"
    ? "started"
    : item.tier === "broken"
      ? "resumed"
      : item.tier === "review"
        ? "replied"
        : "answered"

/** What "done" did to `item`, or `null` for a line without one. */
export const doneHowOf = (item: AttentionItem): ClearedHow | null =>
  item.done === "dismiss"
    ? "dismissed"
    : item.done === "read"
      ? "read"
      : item.done === "hide"
        ? "hidden"
        : null

/** `list` with `entry` first, the same thing never twice, the newest {@link CLEARED_KEPT} kept. */
export const withCleared = (list: ReadonlyArray<Cleared>, entry: Cleared): ReadonlyArray<Cleared> =>
  [entry, ...list.filter((one) => one.id !== entry.id)].slice(0, CLEARED_KEPT)
