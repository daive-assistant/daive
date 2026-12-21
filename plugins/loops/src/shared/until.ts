/**
 * The measure of a loop: where the number is in what its check says, and the goal it must reach.
 * Pure, read by the web (the launch box, the pulse) and the server (each round's measure).
 *
 * A pattern is written by me or by a click, never a regular expression: each word is escaped, so
 * nothing I or Claude write can make a pattern that explodes.
 */

/** "# failed = 0": `#` stands for the number; spaces match any run of spaces; the rest is literal. */
export interface Until {
  readonly words: string
  readonly op: "=" | "<=" | ">="
  readonly goal: number
}

/** ANSI escape sequences: CSI (`ESC [ … final`), OSC (`ESC ] … BEL` or `ESC \`), and two-char ones. */
// biome-ignore lint/suspicious/noControlCharactersInRegex: the very characters it removes
const ANSI = /\u001b(?:\[[0-?]*[ -/]*[@-~]|\][^\u0007\u001b]*(?:\u0007|\u001b\\)?|[@-Z\\-_])/g

/** `text` without its ANSI codes, as a terminal would show it. */
export const withoutAnsi = (text: string): string => text.replace(ANSI, "")

/** A number as an output writes it: thousands separators (`1,234`, `1 234`, `1_234`) and decimals. */
const NUMBER_SOURCE = String.raw`\d{1,3}(?:[,_'\u00a0\u202f]\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?`

/** Nothing glued before a number that would make it part of a word, a version or a decimal. */
const BEFORE_NUMBER = String.raw`(?<![\p{L}\p{N}._])`
/** No digit after a number, and no decimal that it would be cut from. */
const AFTER_NUMBER = String.raw`(?!\p{N}|\.\d)`

/** Every number of a line. */
const NUMBER = new RegExp(`${BEFORE_NUMBER}(?:${NUMBER_SOURCE})${AFTER_NUMBER}`, "gu")

/** The value of a number as an output writes it. */
const valueOfNumber = (text: string): number => Number(text.replace(/[,_'\u00a0\u202f]/g, ""))

/** Spaces in a pattern match any run of spaces, never a line end. */
const SPACES = "[ \\t\\u00a0]+"

/** What separates the words that name a number from the rest of its line. */
const SEPARATOR = /[|,()]/

/** A run of characters that is neither a space nor a separator. */
const GLUED_AFTER = /^[^\s|,()]*/
const GLUED_BEFORE = /[^\s|,()]*$/

/** `text` escaped for a regular expression in unicode mode. */
const escaped = (text: string): string => text.replace(/[\\^$.*+?()[\]{}|/]/g, "\\$&")

const LETTER_OR_DIGIT = /^[\p{L}\p{N}]$/u

/**
 * A word of a pattern: literal, and a plural reads its singular (`errors` reads `Found 1 error`),
 * as a singular reads its plural (a click on `1 problem` still reads `3 problems`).
 */
const wordSource = (word: string): string => {
  if (!/^\p{L}{3,}$/u.test(word)) return escaped(word)
  const base = word.endsWith("s") ? word.slice(0, -1) : word
  return `${escaped(base)}s?`
}

/** The regular expression of a pattern; its one group is the number. */
const patternOf = (words: string): RegExp => {
  const tokens = words.trim().split(/\s+/)
  const sources = tokens.map((token) => {
    const at = token.indexOf("#")
    if (at < 0) return wordSource(token)
    const before = token.slice(0, at)
    const after = token.slice(at + 1)
    return `${escaped(before)}${before === "" ? BEFORE_NUMBER : ""}(${NUMBER_SOURCE})${
      after === "" ? AFTER_NUMBER : ""
    }${escaped(after)}`
  })
  const first = tokens[0]?.[0] ?? ""
  const last = tokens.at(-1)?.at(-1) ?? ""
  const start = first !== "#" && LETTER_OR_DIGIT.test(first) ? "(?<![\\p{L}\\p{N}])" : ""
  const end = last !== "#" && LETTER_OR_DIGIT.test(last) ? "(?![\\p{L}\\p{N}])" : ""
  return new RegExp(`${start}${sources.join(SPACES)}${end}`, "gdu")
}

/** Every place where `words` reads a number in `output` (ANSI codes already out), in order. */
const readingsOf = (
  output: string,
  words: string,
): ReadonlyArray<{ readonly at: number; readonly value: number }> =>
  [...output.matchAll(patternOf(words))].flatMap((match) => {
    const text = match[1]
    const at = match.indices?.[1]?.[0]
    return text === undefined || at === undefined ? [] : [{ at, value: valueOfNumber(text) }]
  })

/** Exactly one `#`, then an operator and a number. */
export const parseUntil = (text: string): Until | null => {
  const match = /^(.*?)\s*(<=|>=|=)\s*(-?\d+(?:\.\d+)?)\s*$/su.exec(text.trim())
  if (match === null) return null
  const words = (match[1] ?? "").trim().replace(/\s+/g, " ")
  if (words.split("#").length !== 2) return null
  const op = match[2] as Until["op"]
  return { words, op, goal: Number(match[3]) }
}

export const untilText = (until: Until): string => `${until.words} ${until.op} ${until.goal}`

/** The last match in the output, ANSI codes out, thousands separators read; `null`: none. */
export const readNumber = (output: string, until: Until): number | null =>
  readingsOf(withoutAnsi(output), until.words).at(-1)?.value ?? null

export const meets = (until: Until, value: number): boolean =>
  until.op === "="
    ? value === until.goal
    : until.op === "<="
      ? value <= until.goal
      : value >= until.goal

/**
 * The value a measure keeps. A missing number is not always a failure: when the check exits with
 * 0, the number is missing and 0 would meet the goal (a test runner that prints nothing once all
 * passes), the value is 0. Otherwise it is unknown.
 */
export const measuredValue = (output: string, until: Until, exit: number | null): number | null => {
  const value = readNumber(output, until)
  if (value !== null) return value
  return exit === 0 && meets(until, 0) ? 0 : null
}

/** Whether `a` is nearer the goal than `b`. */
export const isBetter = (until: Until, a: number, b: number): boolean =>
  until.op === "<="
    ? a < b
    : until.op === ">="
      ? a > b
      : Math.abs(a - until.goal) < Math.abs(b - until.goal)

/** Every number of a line, where it starts and ends, for the buttons. The line has no ANSI code. */
export const numbersIn = (
  line: string,
): ReadonlyArray<{ readonly at: number; readonly text: string; readonly value: number }> =>
  [...line.matchAll(NUMBER)].map((match) => ({
    at: match.index,
    text: match[0],
    value: valueOfNumber(match[0]),
  }))

/** Up to `max` words of `text`, from its start, until a separator or its end. */
const wordsAfter = (text: string, max: number): ReadonlyArray<string> => {
  const words: Array<string> = []
  let rest = text
  while (words.length < max) {
    const match = /^[ \t\u00a0]*([^\s|,()]+)/.exec(rest)
    if (match === null || match[1] === undefined) break
    words.push(match[1])
    rest = rest.slice(match[0].length)
  }
  return words
}

/** The words of `text` back to a separator or its start, the last `max` of them. */
const wordsBefore = (text: string, max: number): ReadonlyArray<string> => {
  const parts = text.split(SEPARATOR)
  const segment = parts.at(-1) ?? ""
  return segment.trim() === "" ? [] : segment.trim().split(/\s+/).slice(-max)
}

/** A token that would add a `#` to a pattern cannot be written: it is left out. */
const writable = (token: string): boolean => !token.includes("#")

/**
 * What a click writes, given the whole output: the number and the words that name it, made
 * unique. Up to two words after the number (up to `|`, `,`, `(`, `)` or the line's end), else
 * those before it. When the pattern would read another number of the output (the last match
 * wins), the words before it on its line are added: a click on the `3` of `Test Files 3 failed`
 * gives `Test Files # failed`, not `# failed`, which would read the line `Tests`. The goal it
 * proposes is `>= 100` when `%` follows the number, `= 0` otherwise.
 */
export const untilFromClick = (output: string, line: number, at: number): Until => {
  const lines = withoutAnsi(output).split("\n")
  const text = lines[line] ?? ""
  const number = numbersIn(text).find((one) => at >= one.at && at < one.at + one.text.length)
  if (number === undefined) return { words: "#", op: "=", goal: 0 }
  const offset = lines.slice(0, line).reduce((sum, one) => sum + one.length + 1, 0) + number.at

  const before = text.slice(0, number.at)
  const after = text.slice(number.at + number.text.length)
  const gluedBefore = GLUED_BEFORE.exec(before)?.[0] ?? ""
  const gluedAfter = GLUED_AFTER.exec(after)?.[0] ?? ""
  const core = `${writable(gluedBefore) ? gluedBefore : ""}#${writable(gluedAfter) ? gluedAfter : ""}`
  const following = wordsAfter(after.slice(gluedAfter.length), 2).filter(writable)
  const preceding = before.slice(0, before.length - gluedBefore.length)

  const percent = /^[ \t\u00a0]*%/.test(after)
  const goal = percent ? ({ op: ">=", goal: 100 } as const) : ({ op: "=", goal: 0 } as const)

  const reads = (words: string) => readingsOf(withoutAnsi(output), words).at(-1)?.at === offset
  const named = following.length > 0 || core !== "#"
  const minimal = [...(named ? [] : wordsBefore(preceding, 2).filter(writable)), core, ...following]
  if (reads(minimal.join(" "))) return { words: minimal.join(" "), ...goal }
  const whole = [...wordsBefore(preceding, 4).filter(writable), core, ...following]
  return { words: whole.join(" "), ...goal }
}
