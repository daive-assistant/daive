import { Schema } from "effect"
import { BUDGETS } from "../web/model/budgets.ts"

/**
 * What `pnpm bench` measures of the server, pure: the numbers of one pass, their medians over
 * passes, how they stand against `BUDGETS.server`, the file `--save` writes and `--against`
 * reads, and the gap between two runs.
 */

/** The numbers of one pass. */
export interface Pass {
  /** `WatchSession` of the long conversation: from the subscription to its last entry. */
  readonly replayMs: number
  /** The heap a server holds more once that conversation is loaded, in megabytes. */
  readonly heapGrowthMb: number
  /** From an entry's `at` (its `append`) to the client, while three sessions write: each one. */
  readonly entryLagsMs: ReadonlyArray<number>
  /** From a draft's `at` (its `offer`) to the client: each one. */
  readonly draftLagsMs: ReadonlyArray<number>
  /** What the client received of the three sessions, as JSON, per second of their writing. */
  readonly bytesPerSecond: number
}

/** The medians of a run's passes: what is kept, compared and saved. */
export const Medians = Schema.Struct({
  replayMs: Schema.Number,
  entryPublishP95Ms: Schema.Number,
  draftLagP95Ms: Schema.Number,
  heapGrowthMb: Schema.Number,
  bytesPerSecond: Schema.Number,
})
export type Medians = typeof Medians.Type

/** What `--save <file>` writes, v1: where it was measured, and its medians. */
export const BenchFile = Schema.Struct({
  version: Schema.Literal(1),
  /** The commit measured; `null` outside a git checkout. */
  commit: Schema.NullOr(Schema.String),
  node: Schema.String,
  cpu: Schema.String,
  medians: Medians,
})
export type BenchFile = typeof BenchFile.Type

/** The `p` percentile (0 to 1) of `values`, by the nearest rank; `null` without one. */
export const percentile = (values: ReadonlyArray<number>, p: number): number | null => {
  if (values.length === 0) return null
  const sorted = values.toSorted((a, b) => a - b)
  const rank = Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1))
  return sorted[rank] ?? null
}

/** The median of `values`; 0 without one. */
export const medianOf = (values: ReadonlyArray<number>): number => {
  if (values.length === 0) return 0
  const sorted = values.toSorted((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 1
    ? (sorted[middle] ?? 0)
    : ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2
}

/** The medians of `passes`: each pass's own numbers first (its p95s), then their median. */
export const mediansOf = (passes: ReadonlyArray<Pass>): Medians => ({
  replayMs: medianOf(passes.map((pass) => pass.replayMs)),
  entryPublishP95Ms: medianOf(passes.map((pass) => percentile(pass.entryLagsMs, 0.95) ?? 0)),
  draftLagP95Ms: medianOf(passes.map((pass) => percentile(pass.draftLagsMs, 0.95) ?? 0)),
  heapGrowthMb: medianOf(passes.map((pass) => pass.heapGrowthMb)),
  bytesPerSecond: medianOf(passes.map((pass) => pass.bytesPerSecond)),
})

/**
 * Beyond this, the bytes three writing sessions send call for a spec of text appends on the wire
 * (« Quand toucher au fil »): not before.
 */
export const WIRE_BYTES_PER_SECOND = 1_000_000

/** A number of the run against its limit. */
export interface Verdict {
  readonly name: keyof Medians
  readonly value: number
  readonly limit: number
  readonly within: boolean
}

/** Each median against its limit of `BUDGETS.server` (the bytes against `WIRE_BYTES_PER_SECOND`). */
export const verdictsOf = (medians: Medians): ReadonlyArray<Verdict> => {
  const limits: Readonly<Record<keyof Medians, number>> = {
    ...BUDGETS.server,
    bytesPerSecond: WIRE_BYTES_PER_SECOND,
  }
  return (Object.keys(limits) as ReadonlyArray<keyof Medians>).map((name) => ({
    name,
    value: medians[name],
    limit: limits[name],
    within: medians[name] <= limits[name],
  }))
}

/** How far a run may be worse than the one it is compared with: 25 %. */
export const TOLERANCE = 0.25

/** A median of the run against the same of an earlier run. */
export interface Gap {
  readonly name: keyof Medians
  readonly before: number
  readonly now: number
  /** `now / before - 1`; 0 when both are 0. */
  readonly change: number
  /** Worse by more than `TOLERANCE`. */
  readonly worse: boolean
}

/** `now` against `before`, number by number: every number of the bench is better lower. */
export const gapsOf = (now: Medians, before: Medians): ReadonlyArray<Gap> =>
  (Object.keys(now) as ReadonlyArray<keyof Medians>).map((name) => {
    const change =
      before[name] === 0
        ? now[name] === 0
          ? 0
          : Number.POSITIVE_INFINITY
        : now[name] / before[name] - 1
    return { name, before: before[name], now: now[name], change, worse: change > TOLERANCE }
  })

const rounded = (value: number) =>
  Number.isFinite(value) ? (Math.round(value * 10) / 10).toString() : "∞"

/** The run as a table of text: each median, its limit and where it stands; then the gaps. */
export const reportOf = (medians: Medians, gaps: ReadonlyArray<Gap> | null): string => {
  const lines = [
    "| Measure | Median | Limit | |",
    "| --- | --- | --- | --- |",
    ...verdictsOf(medians).map(
      ({ name, value, limit, within }) =>
        `| ${name} | ${rounded(value)} | ${rounded(limit)} | ${within ? "within" : "over"} |`,
    ),
  ]
  if (gaps === null) return lines.join("\n")
  return [
    ...lines,
    "",
    "| Measure | Before | Now | Change | |",
    "| --- | --- | --- | --- | --- |",
    ...gaps.map(
      ({ name, before, now, change, worse }) =>
        `| ${name} | ${rounded(before)} | ${rounded(now)} | ${rounded(change * 100)} % | ${worse ? "worse" : "same"} |`,
    ),
  ].join("\n")
}

/** `text` as a saved run, or why it is not one. */
export const decodeBenchFile = (text: string): BenchFile | string => {
  try {
    return Schema.decodeUnknownSync(BenchFile)(JSON.parse(text))
  } catch (error) {
    return error instanceof Error ? error.message : String(error)
  }
}
