import type { Follow, ShownWhy } from "../../shared/index.ts"

/**
 * « Shown to Claude »: what it may read without asking me, and may propose to write to. Pure; the
 * one place that decides (`application/shown.ts` keeps its answer in memory).
 *
 * Shown: a row of a followed database, as its view filters it; a page followed alone; a page I
 * opened, for a day after I last opened it, longer while a session works on it. Not shown: a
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

/** Every page shown now, with why; one that is followed and opened is `Followed`. */
export const shownOf = (_input: ShownInput): ReadonlyMap<string, ShownWhy> => new Map()

/** The entries still worth keeping: those not expired, or that a session works on. */
export const stillOpened = (
  _input: Pick<ShownInput, "opened" | "working" | "now">,
): ReadonlyArray<OpenedEntry> => []
