/**
 * How a line of Daive's own starts in a run's log (a write a body made): a line the body prints
 * never starts so, it is escaped (`bodyTextOf`).
 */
export const NOTE_MARK = "[daive] "

/**
 * What a body printed, as its log keeps it: a line that would read as one of Daive's own (blanks
 * before it included) starts with a backslash. `atLineStart`: the log ended a line before it.
 */
export const bodyTextOf = (chunk: string, atLineStart: boolean): string =>
  chunk.replace(/(^|\n)(?=[\t\r ]*\[daive\] )/g, (lead, _group, offset: number) =>
    offset === 0 && lead === "" && !atLineStart ? lead : `${lead}\\`,
  )

/** A line of Daive's own, on a line of its own whatever the body left unfinished. */
export const noteTextOf = (line: string, atLineStart: boolean): string =>
  `${atLineStart ? "" : "\n"}${NOTE_MARK}${line.replace(/\n+$/, "")}\n`
