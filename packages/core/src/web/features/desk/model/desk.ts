import type { AttentionItem, AttentionTier, AttentionView } from "@daive/sdk/contracts"

/** The lines of one place of the order, in order. */
export interface TierGroup {
  readonly tier: AttentionTier
  readonly items: ReadonlyArray<AttentionItem>
}

/** The places that have lines, each with its lines, in the order the server ranked them. */
export const tierGroupsOf = (items: ReadonlyArray<AttentionItem>): ReadonlyArray<TierGroup> => {
  const groups: Array<{ tier: AttentionTier; items: Array<AttentionItem> }> = []
  for (const item of items) {
    const last = groups.at(-1)
    if (last?.tier === item.tier) last.items.push(item)
    else groups.push({ tier: item.tier, items: [item] })
  }
  return groups
}

/** How many things wait for me: what the sidebar and the tab's title say; `null` for none. */
export const waitingCountOf = (view: AttentionView): number | null =>
  view.items.length === 0 ? null : view.items.length

/** The window's title with the count of what waits for me before it: `(7) Desk · Daive`. */
export const withWaitingCount = (title: string, count: number | null): string =>
  count === null ? title : `(${count}) ${title}`
