/**
 * What "Try it" shows of a check run before the launch, pure: its lines with their numbers (each a
 * button of the launch box), the words a number is read with, and what the try says of the loop.
 */
import type { TryOutput } from "@daive/sdk/contracts"
import { measuredValue, meets, numbersIn, type Until, withoutAnsi } from "../../shared/until.ts"

/** The lines of a try the launch box keeps: the last ones. */
export const TRY_LINES = 400

/** A try that runs longer says I can launch without waiting. */
export const TRY_SLOW_MS = 120_000

/** The exit code of a shell whose command does not exist. */
const NOT_FOUND = 127

export type TrySource = "stdout" | "stderr"

/** A line of a try: where it is in its output (for `untilFromClick`), its text, its numbers. */
export interface TryLine {
  readonly source: TrySource
  readonly index: number
  readonly text: string
  readonly numbers: ReadonlyArray<{
    readonly at: number
    readonly text: string
    readonly value: number
  }>
}

/** The lines of one output, ANSI codes out, its last empty line left out. */
const linesOf = (output: string): ReadonlyArray<string> => {
  const lines = withoutAnsi(output).split("\n")
  return lines.at(-1) === "" ? lines.slice(0, -1) : lines
}

/** `stdout`, then `stderr`: the last `TRY_LINES` lines of both, each with its numbers. */
export const tryLinesOf = (
  output: Pick<TryOutput, "stdout" | "stderr">,
): ReadonlyArray<TryLine> => {
  const of = (source: TrySource): ReadonlyArray<TryLine> =>
    linesOf(output[source]).map((text, index) => ({
      source,
      index,
      text,
      numbers: numbersIn(text),
    }))
  return [...of("stdout"), ...of("stderr")].slice(-TRY_LINES)
}

/** What separates the words that name a number from the rest of its line. */
const SEPARATOR = /[|,()]/

/**
 * The few words a number is read with, for a screen reader: the number and up to two words after
 * it (up to a separator), else up to two words before it. `14` of `Tests  14 failed | 612 passed`
 * is `14 failed`.
 */
export const numberContext = (line: string, at: number, text: string): string => {
  const after = (line.slice(at + text.length).split(SEPARATOR)[0] ?? "").trimEnd()
  if (after.trim() !== "") {
    return /^\S+(?:\s+\S+){0,2}/.exec(`${text}${after}`)?.[0] ?? text
  }
  const before = (line.slice(0, at).split(SEPARATOR).at(-1) ?? "").trim().split(/\s+/)
  return [...before.filter((word) => word !== "").slice(-2), text].join(" ")
}

/** What a try says of the loop it would start. */
export type TryVerdict =
  | { readonly _tag: "Running" }
  /** The command did not run (`Exit 127`, or the shell could not start). */
  | { readonly _tag: "NotRun" }
  | { readonly _tag: "TimedOut" }
  | {
      readonly _tag: "Ended"
      readonly code: number
      /** The number `until` reads, as a round's measure would; `null`: none, or no `until`. */
      readonly value: number | null
      /** The loop would end at once: its check already says it is done. */
      readonly passes: boolean
      /** `until` reads no number in this output. */
      readonly noMatch: boolean
    }

/** The number `until` reads in a try, as the measure reads it: `stdout` first, then `stderr`. */
export const triedValue = (output: TryOutput, until: Until): number | null => {
  const exit = output.end?._tag === "Exited" ? output.end.code : null
  return measuredValue(output.stdout, until, null) ?? measuredValue(output.stderr, until, exit)
}

/** What the try says: still running, did not run, or how it ended against `until`. */
export const verdictOf = (output: TryOutput, until: Until | null): TryVerdict => {
  const end = output.end
  if (end === null) return { _tag: "Running" }
  if (end._tag === "NotStarted") return { _tag: "NotRun" }
  if (end._tag === "TimedOut") return { _tag: "TimedOut" }
  if (end.code === NOT_FOUND) return { _tag: "NotRun" }
  if (until === null) {
    return { _tag: "Ended", code: end.code, value: null, passes: end.code === 0, noMatch: false }
  }
  const value = triedValue(output, until)
  return {
    _tag: "Ended",
    code: end.code,
    value,
    passes: value !== null && meets(until, value),
    noMatch: value === null,
  }
}
