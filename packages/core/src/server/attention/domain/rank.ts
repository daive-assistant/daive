import { AttentionItem, type AttentionTier, type AttentionView } from "@daive/sdk/contracts"
import type { Fact } from "./facts.ts"

/** The five places of the order, the first first. */
export const TIERS: ReadonlyArray<AttentionTier> = [
  "expiring",
  "blocking",
  "approve",
  "broken",
  "review",
]

/** The place of a fact: an answer that expires goes first, one that does not blocks. */
export const tierOf = (fact: Pick<Fact, "group" | "expiresAt">): AttentionTier =>
  fact.group === "answer" ? (fact.expiresAt === null ? "blocking" : "expiring") : fact.group

/** Two facts alone decide their order: none depends on a third. A flagged one goes before its peers. */
export const compareFacts = (a: Fact, b: Fact): number =>
  TIERS.indexOf(tierOf(a)) - TIERS.indexOf(tierOf(b)) ||
  (a.expiresAt ?? 0) - (b.expiresAt ?? 0) ||
  Number(b.flagged) - Number(a.flagged) ||
  a.since - b.since ||
  (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)

/**
 * What waits for me, in order: five places, then a date, never a score. What I snoozed until
 * after `now` is apart, the soonest back first; `nextDeadline` is the soonest `expiresAt` of what
 * waits.
 */
export const rank = (
  facts: ReadonlyArray<Fact>,
  snoozes: ReadonlyMap<string, number>,
  now: number,
): AttentionView => {
  const asleepUntil = (fact: Pick<Fact, "id">): number | null => {
    const until = snoozes.get(fact.id)
    return until !== undefined && until > now ? until : null
  }
  const ranked = facts
    .toSorted(compareFacts)
    .map(
      ({ flagged: _flagged, ...fact }) =>
        new AttentionItem({ ...fact, tier: tierOf(fact), snoozedUntil: asleepUntil(fact) }),
    )
  const items = ranked.filter((item) => item.snoozedUntil === null)
  // A stable sort: the same hour keeps the order above.
  const snoozed = ranked
    .filter((item) => item.snoozedUntil !== null)
    .toSorted((a, b) => (a.snoozedUntil ?? 0) - (b.snoozedUntil ?? 0))
  const deadlines = items.flatMap((item) => (item.expiresAt === null ? [] : [item.expiresAt]))
  return { items, snoozed, nextDeadline: deadlines.length === 0 ? null : Math.min(...deadlines) }
}
