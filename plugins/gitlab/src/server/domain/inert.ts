/**
 * What Daive posts to GitLab, made inert: a model wrote it, led by what anyone wrote on the merge
 * request, so nothing in it may act with my rights. Pure.
 *
 * What every Markdown reads (mentions, links to them, HTML, alerts, drawn tables) is the SDK's
 * (`@daive/sdk/server`, `inert.ts`). What is GitLab's own is here: a line that starts with `/` is a
 * quick action, run with my rights, and the code GitLab renders as a table (`json:table`) may write
 * a mention otherwise.
 */
import { type InertRules, inertOf as inertTextOf, LINE_MARKS } from "@daive/sdk/server"

/** The first line of a block of code, up to its language. */
const CODE_LANGUAGE = new RegExp(`^${LINE_MARKS}(?:\`{3,}(?=[^\`]*$)|~{3,})[ \\t]*[\\w+#-]*`)

/** `line`, saying no more than its language when it may open code rendered as a table. */
const withoutCodeTable = (line: string): string =>
  /table|[&\\]/i.test(line) ? (CODE_LANGUAGE.exec(line)?.[0] ?? line) : line

/** `text` with no line GitLab runs as a quick action: a `/` that starts one is escaped. */
export const withoutQuickAction = (text: string): string => text.replace(/^([ \t]*)\//gm, "$1\\/")

/**
 * What GitLab reads in a line beyond Markdown: quick actions, code rendered as a table, and a tag
 * whose attributes make one of its code (`<pre lang="json:table">`).
 */
export const GITLAB_INERT: InertRules = {
  outsideCode: withoutQuickAction,
  beforeMentions: withoutCodeTable,
  tagsAct: (line) => /table/i.test(line),
}

/**
 * `text` as Daive posts it to GitLab: no line starts with `/`, which GitLab would run as a quick
 * action (`/approve`, `/merge`), and nothing names someone, a team or `@all`, whom GitLab would
 * notify (`withoutMention`). Escaped with a backslash, each shows as it is. No line opens an HTML
 * block either, where these escapes would not hold, nor code GitLab renders as a table.
 */
export const inertOf = (text: string): string => inertTextOf(text, GITLAB_INERT)

/**
 * Whether a comment's text can name the file `path` in code (`` `src/a.ts` ``), where nothing of it
 * acts: no backtick ends the code, and no line break starts a line GitLab could run as a quick
 * action. Git takes both in a path, which whoever pushed the branch named.
 */
export const nameableInText = (path: string): boolean => !/[`\r\n]/.test(path)

/** `text` about the file `path`, without a line: the file named first. Only for a nameable path. */
export const textAboutFile = (path: string, text: string): string => `\`${path}\`\n\n${text}`
