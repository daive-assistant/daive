/**
 * Text from outside (Claude, a command, a tool, a title someone typed) shown on one line: never
 * Markdown, never a link, never a control that moves the cursor or turns the text around.
 */

/** ANSI escape sequences: CSI (`ESC [ … final`), OSC (`ESC ] … BEL` or `ESC \`), and two-char ones. */
// biome-ignore lint/suspicious/noControlCharactersInRegex: the very characters it removes
const ANSI = /\u001b(?:\[[0-?]*[ -/]*[@-~]|\][^\u0007\u001b]*(?:\u0007|\u001b\\)?|[@-Z\\-_])/g

/** C0 and C1 controls, and DEL. Tabs and line ends are whitespace, folded below. */
// biome-ignore lint/suspicious/noControlCharactersInRegex: the very characters it removes
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/g

/** Bidirectional marks, embeddings, overrides and isolates: text that reads in another order. */
const BIDI = /[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g

/** The mark a line cut short ends with. */
const ELLIPSIS = "…"

/**
 * One line of text from Claude, a command or a tool: ANSI codes, control and bidi characters
 * removed, every run of whitespace (line ends included) one space, trimmed. With `max`, at most
 * `max` characters, the last an ellipsis when it was cut; a surrogate pair is never split.
 */
export const plainLine = (text: string, max?: number): string => {
  const line = text
    .replace(ANSI, "")
    .replace(/[\t\n\r\u2028\u2029]+/g, " ")
    .replace(CONTROL, "")
    .replace(BIDI, "")
    .replace(/\s+/g, " ")
    .trim()
  if (max === undefined) return line
  const chars = [...line]
  if (chars.length <= max) return line
  if (max <= 0) return ""
  return `${chars
    .slice(0, max - 1)
    .join("")
    .trimEnd()}${ELLIPSIS}`
}
