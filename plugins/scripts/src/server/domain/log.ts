/**
 * The log of a script on its way to its run: stdout and stderr merged, sent every 100 ms by whole
 * lines, each block scrubbed of the vault's values as it goes (a value printed on one line is
 * never cut in two by the pipes), at most `SCRIPT_LIMITS.logBytes` held between two sends. Pure
 * helpers.
 */

/** The marker of what a log lost because it came faster than it could be sent. */
export const LOG_CUT = "[…]\n"

/**
 * The end of `text` within `max` characters (a UTF-16 length, close enough to bytes for a cap),
 * cut at a line when one is near, with `LOG_CUT` before it when something went. The cut may fall
 * inside a line, so `text` is scrubbed before: the end of a vault value would no longer be known.
 */
export const keepTail = (text: string, max: number): string => {
  if (text.length <= max) return text
  const tail = text.slice(text.length - max + LOG_CUT.length)
  const line = tail.indexOf("\n")
  return LOG_CUT + (line >= 0 && line < 200 ? tail.slice(line + 1) : tail)
}

/** What a send takes out of what is held, and what it leaves for the next one. */
export interface LogSplit {
  readonly send: string
  readonly keep: string
}

/**
 * Splits what is held: every whole line goes, the line still being written waits for its end. The
 * last send (the process is gone) takes everything.
 */
export const splitLines = (held: string, last: boolean): LogSplit => {
  if (last) return { send: held, keep: "" }
  const cut = held.lastIndexOf("\n") + 1
  return { send: held.slice(0, cut), keep: held.slice(cut) }
}

/** The lines of a block a send took, as the run's log takes them: one by one, no line ending. */
export const linesOf = (block: string): ReadonlyArray<string> => {
  if (block === "") return []
  const lines = block.split("\n").map((line) => (line.endsWith("\r") ? line.slice(0, -1) : line))
  if (block.endsWith("\n")) lines.pop()
  return lines
}
