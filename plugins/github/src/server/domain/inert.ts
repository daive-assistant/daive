/**
 * What Daive posts to GitHub, made inert: a model or a script wrote it, led by what anyone wrote on
 * the pull request, so nothing in it may act with my rights. Pure.
 *
 * What every Markdown reads (mentions, links to them, HTML) is the SDK's (`@daive/sdk/server`,
 * `inert.ts`). What is GitHub's own is here: it reads mentions once Markdown took the backslashes
 * away, so an `@` is parted from the name by a space of no width; a word such as `Fixes` before a
 * reference closes an issue, and is parted from it the same way; and a line that starts with `/word`
 * is a command some workflow may listen to. References and addresses alone are left: they only link.
 */
import {
  type InertRules,
  type InertUpdate,
  inertAfter,
  inertLineOf,
  inertUpdateOf,
  linePlacementOf,
} from "@daive/sdk/server"

/** A space of no width: nothing shows, and GitHub no longer reads the two sides as one. */
export const APART = "\u200B"

const RULES: InertRules = { at: `@${APART}` }

/** What names an issue: `#12`, `GH-12`, `acme/api#12`, or its address. */
const ISSUE = String.raw`(?:(?:[\w.-]+\/[\w.-]+)?#\d|GH-\d|https?:\/\/[^\s)>]+\/(?:issues|pull)\/\d)`

/**
 * A word that closes the issue named after it, whatever marks stand between the two (a colon,
 * emphasis, a link's bracket, a line break).
 */
const CLOSING = new RegExp(
  String.raw`\b(close[sd]?|fix(?:e[sd])?|resolve[sd]?)(?=(?:&[a-z]+;|[^A-Za-z0-9${APART}]){1,40}?${ISSUE})`,
  "gi",
)

/** A letter, a digit, `#` or `/` written as a character reference: written as itself. */
const PLAIN_REFERENCE = /&#(?:0*(\d{2,3})|[xX]0*([0-9a-fA-F]{2}));?/g
const withoutPlainReference = (text: string): string =>
  text.replace(PLAIN_REFERENCE, (whole, decimal?: string, hex?: string) => {
    const code = decimal === undefined ? Number.parseInt(hex ?? "", 16) : Number(decimal)
    const character = String.fromCharCode(code)
    return code < 128 && /[A-Za-z0-9#/]/.test(character) ? character : whole
  })

/** `text` with no issue it closes, and no line that starts with a command. */
const withoutAction = (text: string): string =>
  withoutPlainReference(text)
    .replace(CLOSING, `$1${APART}`)
    .replace(/^([ \t]*)\/(?=\w)/gm, "$1\\/")

const linesOf = (text: string): ReadonlyArray<string> => text.split(/\r\n?|\n/)

/**
 * `lines` with what closes an issue or runs a command parted, but in those `asIs` leaves. Read by
 * runs of lines, not one by one: a word that closes may stand at the end of the line before.
 */
const partedOf = (
  lines: ReadonlyArray<string>,
  asIs: (line: number) => boolean,
): ReadonlyArray<string> => {
  const sent: Array<string> = []
  let run: Array<string> = []
  const close = () => {
    if (run.length > 0) sent.push(...withoutAction(run.join("\n")).split("\n"))
    run = []
  }
  lines.forEach((line, at) => {
    if (asIs(at)) {
      close()
      sent.push(line)
    } else {
      run.push(line)
    }
  })
  close()
  return sent
}

/**
 * `text` as Daive posts it to GitHub: it names nobody, closes nothing and runs no command. A block
 * of code that is closed for sure is left as it is: GitHub reads nothing in it.
 */
export const inertOf = (text: string): string => {
  const lines = linesOf(text)
  const { code } = linePlacementOf(lines)
  const sent: Array<string> = []
  for (const [at, line] of partedOf(lines, code).entries()) {
    sent.push(code(at) ? line : inertAfter(sent.at(-1) ?? "", inertLineOf(line, RULES)))
  }
  return sent.join("\n")
}

/**
 * `wanted` as it is written over the description `current` (`inertUpdateOf` of the SDK). A line that
 * was there and acted already is sent as it is: the issue its author closes stays closed by it. A
 * new line, or one that was in code and is no longer, closes nothing and runs nothing.
 */
export const descriptionUpdateOf = (current: string, wanted: string): InertUpdate => {
  const before = linesOf(current)
  const after = linesOf(wanted)
  const was = linePlacementOf(before)
  const is = linePlacementOf(after)
  const acted = new Set(before.filter((_, at) => !was.quiet(at)))
  const parted = partedOf(after, (at) => is.code(at) || acted.has(after[at] ?? ""))
  return inertUpdateOf(current, parted.join("\n"), RULES)
}

/**
 * Whether a comment's text can name the file `path` in code (`` `src/a.ts` ``), where nothing of it
 * acts: no backtick ends the code, and no line break starts a line. Git takes both in a path, which
 * whoever pushed the branch named.
 */
export const nameableInText = (path: string): boolean => !/[`\r\n]/.test(path)

/** `text` about the file `path`: the file named first. Only for a nameable path. */
export const textAboutFile = (path: string, text: string): string => `\`${path}\`\n\n${text}`
