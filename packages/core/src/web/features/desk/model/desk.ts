import type {
  AttentionItem,
  AttentionTier,
  AttentionView,
  Text,
  Wait,
} from "@daive/sdk/contracts"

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

/** The window's title with the mark of what waits for me before it: `(7 · 2:32 PM) Desk · Daive`. */
export const withWaitingMark = (title: string, mark: string | null): string =>
  mark === null ? title : `(${mark}) ${title}`

/** How many lines a place shows before "Show more". */
export const TIER_SHOWN = 20

/**
 * The lines of `order` to draw, by place (a stable sort: the settled order stays within a place),
 * each place cut at 20 unless `expanded`; the line `open` is always drawn. With how many more each
 * place holds.
 */
export const shownLinesOf = (
  order: ReadonlyArray<AttentionItem>,
  expanded: ReadonlySet<AttentionTier>,
  open: string | null,
): {
  readonly lines: ReadonlyArray<AttentionItem>
  readonly more: ReadonlyMap<AttentionTier, number>
} => {
  const sorted = order.toSorted((a, b) => TIERS.indexOf(a.tier) - TIERS.indexOf(b.tier))
  const counts = new Map<AttentionTier, number>()
  const more = new Map<AttentionTier, number>()
  const lines = sorted.filter((item) => {
    const count = (counts.get(item.tier) ?? 0) + 1
    counts.set(item.tier, count)
    if (count <= TIER_SHOWN || expanded.has(item.tier) || item.id === open) return true
    more.set(item.tier, (more.get(item.tier) ?? 0) + 1)
    return false
  })
  return { lines, more }
}

/** The five places, the first first (the server's order). */
const TIERS: ReadonlyArray<AttentionTier> = ["expiring", "blocking", "approve", "broken", "review"]

/**
 * What a run's line says beside its `why`: what a Confirm does (`preview.label`), why a Reply or a
 * Kind waits; nothing for the others.
 */
export const waitDetailOf = (wait: Wait): Text | null =>
  wait._tag === "Confirm"
    ? wait.preview.label
    : wait._tag === "Reply" || wait._tag === "Kind"
      ? wait.reason
      : null
