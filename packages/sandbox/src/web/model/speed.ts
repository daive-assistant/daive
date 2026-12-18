import { BUDGETS } from "./budgets.ts"

/**
 * The measures of the Devtools' tab "Speed", pure: what each one plays, how its frames and times
 * are read, and how its numbers stand against `BUDGETS`. Measures, never checks of a behaviour.
 */

/**
 * `writing`: three new sessions write at once for `WRITING_MS`; `opening`: the median of
 * `OPENINGS` openings of the long conversation of `heavy`.
 */
export const MEASURES = ["writing", "opening"] as const
export type Measure = (typeof MEASURES)[number]

/** How long three sessions write while the frames are counted. */
export const WRITING_MS = 10_000
/** How many sessions write at once. */
export const WRITERS = 3
/** Where they are held: the workspace every `ready` sandbox has. */
export const WRITING_WORKSPACE = "api"
/** The scripted conversation they play, again at each message. */
export const WRITING_CONVERSATION = "writing"
/** What each is sent, and sent again once it is done, while the measure runs. */
export const WRITING_MESSAGE = "Fix the flaky invoice test."

/** How many times the long conversation is opened: the median is kept. */
export const OPENINGS = 3
/** The title of `heavy`'s conversation of 2 000 entries in one turn (`HEAVY_ONE_TURN_TITLE`). */
export const LONG_CONVERSATION_TITLE = "Migrate the mailer to the new queue"
/** A page is open once nothing changed in it for this long; the wait itself is not counted. */
export const OPEN_QUIET_MS = 150
/** An opening that takes longer has failed. */
export const OPEN_TIMEOUT_MS = 10_000

/** A frame within budget lasts less than this. */
export const FRAME_MS = 17

/** What the frames of a measure say. */
export interface FrameStats {
  readonly frames: number
  /** The share of frames under `FRAME_MS`, from 0 to 1; 1 without frames. */
  readonly under: number
  readonly longestMs: number
}

/** The frames between `deltas` (milliseconds from one frame to the next). */
export const frameStatsOf = (deltas: ReadonlyArray<number>): FrameStats => ({
  frames: deltas.length,
  under:
    deltas.length === 0 ? 1 : deltas.filter((delta) => delta < FRAME_MS).length / deltas.length,
  longestMs: deltas.reduce((longest, delta) => Math.max(longest, delta), 0),
})

/** The median of `values`; `null` without one. */
export const median = (values: ReadonlyArray<number>): number | null => {
  if (values.length === 0) return null
  const sorted = values.toSorted((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 1
    ? (sorted[middle] ?? null)
    : ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2
}

/** The screen's refresh rate the frames suggest, in hertz; `null` without frames. */
export const refreshRateOf = (deltas: ReadonlyArray<number>): number | null => {
  const typical = median(deltas.filter((delta) => delta > 0))
  return typical === null ? null : Math.round(1000 / typical)
}

/**
 * When a page counts as open: once nothing changed in it for `OPEN_QUIET_MS`, at its last change,
 * from `start`; `null` while it may still change.
 */
export const openedAfter = (start: number, lastChange: number, now: number): number | null =>
  now - lastChange >= OPEN_QUIET_MS ? Math.max(0, lastChange - start) : null

/** One number of a measure against its limit. */
export type Metric = "framesUnder17ms" | "longestFrameMs" | "finishedNodesRedrawn" | "openMs"

export interface SpeedRow {
  readonly metric: Metric
  readonly value: number
  readonly limit: number
  /** `atLeast`: within when `value >= limit`; `atMost`: when `value <= limit`. */
  readonly bound: "atLeast" | "atMost"
  readonly within: boolean
}

const rowOf = (
  metric: Metric,
  value: number,
  limit: number,
  bound: SpeedRow["bound"],
): SpeedRow => ({
  metric,
  value,
  limit,
  bound,
  within: bound === "atLeast" ? value >= limit : value <= limit,
})

/** The rows of `writing`: its frames, and the finished nodes it redrew (`redraws.ts`). */
export const writingRows = (frames: FrameStats, redrawn: number): ReadonlyArray<SpeedRow> => [
  rowOf("framesUnder17ms", frames.under, BUDGETS.writing.framesUnder17ms, "atLeast"),
  rowOf("longestFrameMs", frames.longestMs, BUDGETS.writing.longestFrameMs, "atMost"),
  rowOf("finishedNodesRedrawn", redrawn, BUDGETS.writing.finishedNodesRedrawn, "atMost"),
]

/** The row of `opening`: the median of its openings, in milliseconds. */
export const openingRows = (openMs: number): ReadonlyArray<SpeedRow> => [
  rowOf("openMs", openMs, BUDGETS.opening.openMs, "atMost"),
]

/** Why the tab cannot measure now: a development build, or `opening` without `heavy`. */
export type SpeedBlock = "development" | "noLongConversation"

export const blockOf = (input: {
  readonly development: boolean
  readonly measure: Measure
  readonly profile: string | null
}): SpeedBlock | null => {
  if (input.development) return "development"
  if (input.measure === "opening" && input.profile !== "heavy") return "noLongConversation"
  return null
}

/** `header` and `lines` as a Markdown table, a `|` in a cell escaped. */
export const tableText = (
  header: ReadonlyArray<string>,
  lines: ReadonlyArray<ReadonlyArray<string>>,
): string => {
  const line = (cells: ReadonlyArray<string>) =>
    `| ${cells.map((cell) => cell.replaceAll("|", "\\|")).join(" | ")} |`
  return [line(header), line(header.map(() => "---")), ...lines.map(line)].join("\n")
}
