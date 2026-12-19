import { isRunUnderWay, type RunSummary, runWorkState, type WorkState } from "@daive/sdk/contracts"

/** Past this many runs on one card, the ended ones that went well fold into one line. */
export const CARD_SHOWN_AT_MOST = 6

/**
 * The runs Claude's launch card `card` of the session `session` started: those whose
 * `launchedBy.toolUse` is the card's id, the oldest first. Pure.
 */
export const cardRunsOf = (
  runs: ReadonlyArray<RunSummary>,
  session: string,
  card: string,
): ReadonlyArray<RunSummary> =>
  runs
    .filter(
      (run) =>
        run.launchedBy._tag === "Session" &&
        run.launchedBy.session === session &&
        run.launchedBy.toolUse === card,
    )
    .toSorted((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id))

/** The order a card's state line counts in: what needs me first, what went well last. */
const STATES: ReadonlyArray<WorkState> = [
  "needsMe",
  "failed",
  "working",
  "waiting",
  "held",
  "stopped",
  "done",
]

/** How many runs of a card are in each state, in the line's order, the empty ones left out. Pure. */
export const cardCountsOf = (
  runs: ReadonlyArray<RunSummary>,
): ReadonlyArray<{ readonly state: WorkState; readonly count: number }> => {
  const counts = new Map<WorkState, number>()
  for (const run of runs) {
    const state = runWorkState(run)
    counts.set(state, (counts.get(state) ?? 0) + 1)
  }
  return STATES.flatMap((state) => {
    const count = counts.get(state) ?? 0
    return count === 0 ? [] : [{ state, count }]
  })
}

/**
 * What a card shows of its runs: every run up to `CARD_SHOWN_AT_MOST`; past it, the runs that
 * are done fold into one count, never one that needs me or failed. Pure.
 */
export const cardShownOf = (
  runs: ReadonlyArray<RunSummary>,
): { readonly shown: ReadonlyArray<RunSummary>; readonly folded: number } => {
  if (runs.length <= CARD_SHOWN_AT_MOST) return { shown: runs, folded: 0 }
  const shown = runs.filter((run) => runWorkState(run) !== "done")
  return { shown, folded: runs.length - shown.length }
}

/**
 * What the run owes Claude, as its card says it: `told` once Claude read its end, `owed` when it
 * ended and Claude will read it; `null` while it works, or when nobody asked. Pure.
 */
export const tellOf = (run: Pick<RunSummary, "tell" | "status">): "told" | "owed" | null => {
  if (run.tell === "told") return "told"
  if (run.tell === null) return null
  const ended = run.status === "succeeded" || run.status === "failed" || run.status === "cancelled"
  return ended ? "owed" : null
}

/**
 * The runs of the session whose ends go to Claude with my next message: ended and owed, either
 * with my next message (`tell: "next"`) or to wake Claude while the session will not start a turn
 * by itself (`holds`: I stopped it, or it failed or was interrupted). The oldest end first. Pure.
 */
export const nextMessageRunsOf = (
  runs: ReadonlyArray<RunSummary>,
  holds: boolean,
): ReadonlyArray<RunSummary> =>
  runs
    .filter(
      (run) => tellOf(run) === "owed" && (run.tell === "next" || (run.tell === "wake" && holds)),
    )
    .toSorted((a, b) => (a.endedAt ?? a.updatedAt) - (b.endedAt ?? b.updatedAt))

/**
 * The runs launched from a session that keep going when it closes: those under way. Closing the
 * session drops their ends' way to Claude, never the runs. Pure.
 */
export const runsKeepingGoingOf = (runs: ReadonlyArray<RunSummary>): ReadonlyArray<RunSummary> =>
  runs.filter((run) => isRunUnderWay(run.status))
