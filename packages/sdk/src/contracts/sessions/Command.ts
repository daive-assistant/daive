import { Schema } from "effect"

/**
 * A shell command I run myself in a session: in my own shell, in the session's folder, without a
 * terminal. What it printed goes to Claude in the format Claude Code gives a command typed after
 * `!` (`<bash-input>`, then `<bash-stdout>` and `<bash-stderr>`): Claude knows it, Claude Code's
 * transcript keeps it, and Daive reads it back from there after a restart, as it reads the `!`
 * commands of a session started in a terminal.
 */

/** The longest command I can run, in characters. */
export const COMMAND_LIMIT = 10_000

/** How much of each of its streams (stdout, stderr) Claude gets: Claude Code's own inline cap. */
export const COMMAND_OUTPUT_LIMIT = 30_000

/** How long a command may run before Daive stops it: Claude Code's longest Bash call. */
export const COMMAND_MINUTES = 10

/** How a command ended. */
export type CommandEnd =
  | { readonly _tag: "Exited"; readonly code: number }
  /** I stopped it. */
  | { readonly _tag: "Stopped" }
  /** It ran past `COMMAND_MINUTES`. */
  | { readonly _tag: "TimedOut"; readonly minutes: number }
  /** The shell could not be started; `stderr` says why. */
  | { readonly _tag: "NotStarted" }

/** A command I ran, as Claude gets it. */
export interface RanCommand {
  readonly command: string
  readonly stdout: string
  readonly stderr: string
  /** `null`: what was read back does not say (a `!` command of a terminal's session). */
  readonly end: CommandEnd | null
  /**
   * Claude was working in the session while it ran (or its message waited for a turn): a check
   * run so may have started before an edit it answers for. Written on the line before the end's.
   */
  readonly overlapped?: true
}

/** A command under way, and what it printed so far (cleaned and scrubbed). */
export const RunningCommand = Schema.Struct({
  /** Its own id: what stopping it names. */
  run: Schema.String,
  command: Schema.String,
  /** The request of Claude it answers, when I ran it from that request's card. */
  request: Schema.NullOr(Schema.String),
  /** Epoch milliseconds. */
  startedAt: Schema.Number,
  stdout: Schema.String,
  stderr: Schema.String,
})
export type RunningCommand = typeof RunningCommand.Type

const INPUT_OPEN = "<bash-input>"
const INPUT_CLOSE = "</bash-input>"
const OUTPUT_OPEN = "<bash-stdout>"
const OUTPUT_MIDDLE = "</bash-stdout><bash-stderr>"
const OUTPUT_CLOSE = "</bash-stderr>"

/** Before the line of the end, in what Claude reads and the transcript keeps. */
const OVERLAPPED_LINE = "[Claude was working in this session while it ran]"
const EXIT_LINE = /^Exit code (\d+)$/
const STOPPED_LINE = "[Stopped by the person before it ended]"
const TIMED_OUT_LINE = /^\[Stopped after (\d+) minutes: it ran too long\]$/
const NOT_STARTED_LINE = "[The command could not start]"

/** The last line of `stderr` that tells Claude how the command ended (English: Claude reads it). */
const endLineOf = (end: CommandEnd): string => {
  switch (end._tag) {
    case "Exited":
      return `Exit code ${end.code}`
    case "Stopped":
      return STOPPED_LINE
    case "TimedOut":
      return `[Stopped after ${end.minutes} minutes: it ran too long]`
    case "NotStarted":
      return NOT_STARTED_LINE
  }
}

/** `stderr` without its last line, and that line. */
const lastLineOf = (stderr: string) => {
  const cut = stderr.lastIndexOf("\n")
  return { rest: cut === -1 ? "" : stderr.slice(0, cut), line: stderr.slice(cut + 1) }
}

/** How the command ended, from the last line of `stderr`, and `stderr` without it. */
const closingLineOf = (
  stderr: string,
): { readonly stderr: string; readonly end: CommandEnd | null } => {
  const { rest, line } = lastLineOf(stderr)
  const exit = EXIT_LINE.exec(line)
  if (exit !== null) return { stderr: rest, end: { _tag: "Exited", code: Number(exit[1]) } }
  if (line === STOPPED_LINE) return { stderr: rest, end: { _tag: "Stopped" } }
  const timedOut = TIMED_OUT_LINE.exec(line)
  if (timedOut !== null) {
    return { stderr: rest, end: { _tag: "TimedOut", minutes: Number(timedOut[1]) } }
  }
  if (line === NOT_STARTED_LINE) return { stderr: rest, end: { _tag: "NotStarted" } }
  return { stderr, end: null }
}

/** How the command ended and whether Claude worked meanwhile, and `stderr` without those lines. */
const endOf = (
  stderr: string,
): { readonly stderr: string; readonly end: CommandEnd | null; readonly overlapped?: true } => {
  const ended = closingLineOf(stderr)
  const { rest, line } = lastLineOf(ended.stderr)
  return line === OVERLAPPED_LINE ? { stderr: rest, end: ended.end, overlapped: true } : ended
}

/** `<bash-stdout>…</bash-stdout><bash-stderr>…</bash-stderr>`: the second half of a `!` command. */
const commandOutputPart = (
  text: string,
): Pick<RanCommand, "stdout" | "stderr" | "end" | "overlapped"> | null => {
  if (!text.startsWith(OUTPUT_OPEN) || !text.endsWith(OUTPUT_CLOSE)) return null
  // The last separator: an output that prints the tags itself stays in stdout.
  const middle = text.lastIndexOf(OUTPUT_MIDDLE)
  if (middle < OUTPUT_OPEN.length) return null
  const stdout = text.slice(OUTPUT_OPEN.length, middle)
  return { stdout, ...endOf(text.slice(middle + OUTPUT_MIDDLE.length, -OUTPUT_CLOSE.length)) }
}

/**
 * What Claude gets of a command I ran, in Claude Code's format for a `!` command, how it ended on
 * the last line of `stderr`. Pure.
 */
export const commandMessageOf = (ran: RanCommand): string => {
  const end = [
    ...(ran.overlapped === true ? [OVERLAPPED_LINE] : []),
    ...(ran.end === null ? [] : [endLineOf(ran.end)]),
  ].join("\n")
  const stderr = ran.stderr === "" ? end : end === "" ? ran.stderr : `${ran.stderr}\n${end}`
  return `${INPUT_OPEN}${ran.command}${INPUT_CLOSE}\n${OUTPUT_OPEN}${ran.stdout}${OUTPUT_MIDDLE}${stderr}${OUTPUT_CLOSE}`
}

/**
 * The command `text` holds, whole: `<bash-input>`, then its output, as `commandMessageOf` writes
 * it; `null` for anything else. With `anywhere`, words may come before it (the answer to a request,
 * which Claude Code may lead with its own words). Pure.
 */
export const ranCommandOf = (
  text: string,
  { anywhere = false }: { readonly anywhere?: boolean } = {},
): RanCommand | null => {
  const trimmed = text.trim()
  const start = trimmed.indexOf(INPUT_OPEN)
  if (start === -1 || (!anywhere && start !== 0)) return null
  const close = trimmed.indexOf(INPUT_CLOSE, start)
  if (close === -1) return null
  const output = commandOutputPart(trimmed.slice(close + INPUT_CLOSE.length).trimStart())
  if (output === null) return null
  return { command: trimmed.slice(start + INPUT_OPEN.length, close), ...output }
}

/**
 * The command of a message that is `<bash-input>` alone: the first of the two messages Claude
 * Code writes for a `!` command; `null` for anything else. Pure.
 */
export const commandInputOf = (text: string): string | null => {
  const trimmed = text.trim()
  if (!trimmed.startsWith(INPUT_OPEN) || !trimmed.endsWith(INPUT_CLOSE)) return null
  const command = trimmed.slice(INPUT_OPEN.length, -INPUT_CLOSE.length)
  return command.includes(INPUT_CLOSE) ? null : command
}

/**
 * The note Claude Code writes before a `!` command it does not answer: for Claude, not for me
 * (`<local-command-caveat>`). Pure.
 */
export const isCommandCaveat = (text: string): boolean => {
  const trimmed = text.trim()
  return trimmed.startsWith("<local-command-caveat>") && trimmed.endsWith("</local-command-caveat>")
}

/**
 * The output of a message that is `<bash-stdout>…</bash-stderr>` alone: the second of the two
 * messages Claude Code writes for a `!` command; `null` for anything else. Pure.
 */
export const commandOutputOf = (
  text: string,
): Pick<RanCommand, "stdout" | "stderr" | "end" | "overlapped"> | null =>
  commandOutputPart(text.trim())
