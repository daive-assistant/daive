/**
 * What Daive posts to GitLab, made inert: a model wrote it, led by what anyone wrote on the merge
 * request, so nothing in it may act with my rights. Pure.
 */

/**
 * An `@` written as an HTML character reference, `&#64;`, `&#x40;` or `&commat;`: Markdown makes it
 * an `@` before GitLab looks for mentions in the text.
 */
const AT_REFERENCE = /&(?:#0*64|#[xX]0*40|commat);/g

/**
 * An `@`, after the backslashes before it. Whatever follows it, GitLab may read it as a mention: of
 * a name, of a team or `@all`, which Markdown may write from a character reference (`@&#97;ll`) or
 * an escape (`@\.name`) after it.
 */
const MENTION = /(\\*)@/g

/**
 * A `<` that starts a line, after the indent and the marks of a quote or a list item before it: it
 * may open an HTML block, in which Markdown reads no escape, so an escaped `@` would mention again.
 */
const HTML_BLOCK = /^((?:[ \t]*(?:>|(?:[-+*]|\d{1,9}[.)])(?=[ \t])))*[ \t]*)</gm

/**
 * `text` as Daive posts it to GitLab: no line starts with `/`, which GitLab would run as a quick
 * action (`/approve`, `/merge`), and no `@` names someone, a team or `@all`, whom GitLab would
 * notify. Escaped with a backslash, each shows as it is; an `@` written as a character reference is
 * written as an `@` first. An `@` right after a letter or a digit (an address) mentions nobody, and
 * one an odd run of backslashes escapes already: both stay as they are. No line opens an HTML block
 * either, where these escapes would not hold: its `<` is escaped too. Code is escaped too: telling
 * it apart as GitLab does would take Markdown's whole grammar, and a mistake would let a mention
 * through.
 */
export const inertOf = (text: string): string =>
  text
    .replace(/^([ \t]*)\//gm, "$1\\/")
    .replace(HTML_BLOCK, "$1\\<")
    .replace(AT_REFERENCE, "@")
    .replace(MENTION, (mention: string, slashes: string, at: number, whole: string) =>
      slashes.length % 2 === 1 || (slashes === "" && /[A-Za-z0-9]/.test(whole[at - 1] ?? ""))
        ? mention
        : `${slashes}\\@`,
    )

/**
 * Whether a comment's text can name the file `path` in code (`` `src/a.ts` ``), where nothing of it
 * acts: no backtick ends the code, and no line break starts a line GitLab could run as a quick
 * action. Git takes both in a path, which whoever pushed the branch named.
 */
export const nameableInText = (path: string): boolean => !/[`\r\n]/.test(path)

/** `text` about the file `path`, without a line: the file named first. Only for a nameable path. */
export const textAboutFile = (path: string, text: string): string => `\`${path}\`\n\n${text}`
