import type { RunSummary } from "@daive/sdk/contracts"
import { type Follow, PAGE_KIND, type ShownWhy } from "../../shared/index.ts"

/**
 * « Shown to Claude »: what it may read without asking me, and may propose to write to. Pure; the
 * one place that decides (`application/shown.ts` keeps its answer in memory).
 *
 * Shown: a row of a followed database, as its view filters it; a page followed alone; a page I
 * opened or launched something on, for a day after I last opened it, longer while a session works on it. Not shown: a
 * sub-page, a page another names, a row outside the filter, a page read with a card.
 */

/** How long a page I opened stays shown. */
export const SHOWN_FOR_MS = 24 * 60 * 60_000

/** A page I opened, and when I last did (epoch milliseconds). */
export interface OpenedEntry {
  readonly page: string
  readonly at: number
}

export interface ShownInput {
  readonly follows: ReadonlyArray<Follow>
  /** The ids of the rows held of each followed database, by `Follow.id`. */
  readonly rows: ReadonlyMap<string, ReadonlySet<string>>
  readonly opened: ReadonlyArray<OpenedEntry>
  /** The pages a session works on now. */
  readonly working: ReadonlySet<string>
  readonly now: number
}

/** Whether what I opened at `at` is still shown for it at `now`, whatever works on it. */
const isFresh = ({ at }: OpenedEntry, now: number): boolean => now < at + SHOWN_FOR_MS

/** The entries still worth keeping: those not expired, or that a session works on. */
export const stillOpened = ({
  opened,
  working,
  now,
}: Pick<ShownInput, "opened" | "working" | "now">): ReadonlyArray<OpenedEntry> =>
  opened.filter((entry) => isFresh(entry, now) || working.has(entry.page))

/** Every page shown now, with why; one that is followed and opened is `Followed`. */
export const shownOf = (input: ShownInput): ReadonlyMap<string, ShownWhy> => {
  const shown = new Map<string, ShownWhy>()
  for (const { id, what } of input.follows) {
    const why: ShownWhy = { _tag: "Followed", follow: id }
    for (const page of what._tag === "Page" ? [what.page] : (input.rows.get(id) ?? [])) {
      if (!shown.has(page)) shown.set(page, why)
    }
  }
  for (const { page, at } of stillOpened(input)) {
    if (shown.has(page)) continue
    shown.set(page, {
      _tag: "Opened",
      until: input.working.has(page) ? null : at + SHOWN_FOR_MS,
    })
  }
  return shown
}

/** When the next of the entries expires, after `now`; `null` when none will. */
export const nextEndOf = (opened: ReadonlyArray<OpenedEntry>, now: number): number | null => {
  const ends = opened.filter((entry) => isFresh(entry, now)).map(({ at }) => at + SHOWN_FOR_MS)
  return ends.length === 0 ? null : Math.min(...ends)
}

/** The entries once I opened `page` at `at`: one a page, never moved back, latest opening first. */
export const openedWith = (
  opened: ReadonlyArray<OpenedEntry>,
  { page, at }: OpenedEntry,
): ReadonlyArray<OpenedEntry> => {
  const before = opened.find((entry) => entry.page === page)
  if (before !== undefined && before.at >= at) return opened
  return [{ page, at }, ...opened.filter((entry) => entry !== before)].toSorted(
    (a, b) => b.at - a.at,
  )
}

/**
 * The pages I launched something on after `since`, and when: launching opens a page as its own
 * page does. Only my own launch counts, never a rule's, a plugin's, a step's nor Claude's.
 */
export const launchedOf = (
  runs: ReadonlyArray<Pick<RunSummary, "launchedBy" | "targets" | "createdAt">>,
  since: number,
): ReadonlyArray<OpenedEntry> =>
  runs
    .filter(
      ({ launchedBy, createdAt }) =>
        createdAt > since &&
        (launchedBy._tag === "Me" || (launchedBy._tag === "Session" && launchedBy.by === "me")),
    )
    .flatMap(({ targets, createdAt }) =>
      Object.values(targets)
        .flat()
        .filter((target) => target.kind === PAGE_KIND)
        .map((target) => ({ page: target.id, at: createdAt })),
    )
