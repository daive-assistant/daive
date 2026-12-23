import type { AttentionItem, SpaceSummary } from "@daive/sdk/contracts"
import { BUDDY, type Place, type RunLookup, rootOf } from "./places.ts"

/** What waits for me, space by space: the desk's lines, each in the space it is about. Pure. */

const sessionOf = (item: AttentionItem): string | null => {
  switch (item.source._tag) {
    case "Request":
    case "Review":
      return item.source.session
    case "Session":
      return item.source.id
    default:
      return null
  }
}

/** Where `item` is answered in the space, or `null` when it is not of this space. */
export const placeOfItem = (
  item: AttentionItem,
  summary: Pick<SpaceSummary, "runs" | "space">,
  lookup: RunLookup,
): Place | null => {
  const session = sessionOf(item)
  if (session !== null && session === summary.space.buddy) return BUDDY
  const run =
    session !== null
      ? lookup.runOfSession(session)
      : item.source._tag === "Run"
        ? item.source.id
        : null
  if (run === null) return null
  const root = rootOf(run, lookup)
  if (!summary.runs.includes(root)) return null
  return { _tag: "Run", id: root, ...(session === null ? {} : { session }) }
}

export interface Waiting {
  readonly item: AttentionItem
  readonly place: Place
}

/** What waits for me in the space, in the desk's order. */
export const waitingIn = (
  summary: Pick<SpaceSummary, "runs" | "space">,
  items: ReadonlyArray<AttentionItem>,
  lookup: RunLookup,
): ReadonlyArray<Waiting> =>
  items.flatMap((item) => {
    const place = placeOfItem(item, summary, lookup)
    return place === null ? [] : [{ item, place }]
  })

/**
 * The next thing that waits, from `after` (the one shown last): in the space `current` first, then
 * in the others, in their order. Round again at the end.
 */
export const nextWaiting = (
  spaces: ReadonlyArray<{ readonly id: string; readonly waiting: ReadonlyArray<Waiting> }>,
  current: string | null,
  after: string | null,
): { readonly space: string; readonly waiting: Waiting } | null => {
  const at = spaces.findIndex((one) => one.id === current)
  const ordered = at === -1 ? spaces : [...spaces.slice(at), ...spaces.slice(0, at)]
  const all = ordered.flatMap(({ id, waiting }) =>
    waiting.map((one) => ({ space: id, waiting: one })),
  )
  const last = all.findIndex((one) => one.waiting.item.id === after)
  return all[(last + 1) % Math.max(all.length, 1)] ?? null
}
