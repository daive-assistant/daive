/**
 * What Daive posts to GitLab, made inert: a model wrote it, led by what anyone wrote on the merge
 * request, so nothing in it may act with my rights. Pure.
 *
 * Nearly everywhere, a backslash before an `@` is enough. What follows also holds where it is not:
 * where a link goes (a link to `@name` mentions, and loses the backslash), the title of an alert
 * (`> [!NOTE] @name`, read again without it), HTML (a block of it keeps the backslash and mentions,
 * and a `<select>` makes text of the code after it, where the backslash shows and mentions), and the
 * code GitLab renders as a table (`json:table`).
 */

/**
 * An `@` written as an HTML character reference, `&#64;`, `&#x40;` or `&commat;`: Markdown makes it
 * an `@` before GitLab looks for mentions in the text. HTML takes a number without its `;` too.
 */
const AT_REFERENCE = /&(?:#0*64(?:;|(?!\d))|#[xX]0*40(?:;|(?![0-9a-fA-F]))|commat;)/g

/**
 * An `@`, after the backslashes before it. Whatever follows it, GitLab may read it as a mention: of
 * a name, of a team or `@all`, which Markdown may write from a character reference (`@&#97;ll`) or
 * an escape (`@\.name`) after it.
 */
const MENTION = /(?<!\\)(\\*)@/g

/** What may stand before the text of a line: the marks of quotes, lists, notes and descriptions. */
const MARKS = String.raw`[ \t\uFEFF]*(?:(?:>|(?:[-+*:~]|\d{1,9}[.)])(?=[ \t])|\[\^[^\]\s]*\]:)[ \t]*)*`

/**
 * A `<` that starts a line, after its marks: it may open an HTML block, in which Markdown reads no
 * escape, so an escaped `@` would mention again.
 */
const HTML_BLOCK = new RegExp(`^(${MARKS})<`, "gm")
const STARTS_HTML = new RegExp(`^${MARKS}<`)

/** The title of an alert, `> [!NOTE] title`: the escapes in it are read twice. */
const ALERT = new RegExp(`^(${MARKS})\\[!(?=.*[@&%\\\\])`, "gm")

/** The first line of a block of code, up to its language. */
const CODE_LANGUAGE = new RegExp(`^${MARKS}(?:\`{3,}(?=[^\`]*$)|~{3,})[ \\t]*[\\w+#-]*`)

/** `line`, saying no more than its language when it may open code rendered as a table. */
const withoutCodeTable = (line: string): string =>
  /table|[&\\]/i.test(line) ? (CODE_LANGUAGE.exec(line)?.[0] ?? line) : line

/** A tag after which HTML reads what follows otherwise: code there may become text. */
const ACTING_TAG =
  /(?<!\\)(\\*)<(?=(?:script|style|title|textarea|xmp|iframe|noembed|noframes|noscript|plaintext|select|frameset|template|svg|math)(?:[\s/>]|$))/gi

/** A tag that may link to a name, or be code GitLab renders as a table, by its attributes. */
const ATTRIBUTE_TAG = /(?<!\\)(\\*)<(?=(?:a|pre)(?:[\s/]|$))/gi

/** The edge of a table drawn with `+---+`, whose cells may hold blocks of HTML. */
const DRAWN_TABLE = new RegExp(`^(${MARKS})\\+(?=[-=:])`, "gm")

/**
 * Where a link goes, when it may be an `@`: written as one, escaped, or encoded. After `](`, also
 * escaped or written as references (GitLab reads the text it gives again, for links with spaces),
 * or after the `]:` of a definition, which holds nothing more but a title.
 */
const LINK_TO_AT =
  /((?:\]|&(?:#0*93|#x0*5d|rsqb|rbrack);?)(?:\\?\(|&(?:#0*40|#x0*28|lpar);?)\s*(?:<\s*)?)(?=[@%&\\])/gi
const DEFINED_AS_AT = /(\]:\s*(?:<\s*)?)(?=[@%&\\])(?=[^\s>\]]*>?[ \t]*(?:$|["'(]))/g

/** A wiki link that may go to an `@`, or that the line does not end: `[[@name]]`, `[[text|@name]]`. */
const WIKI_LINK = /(?<!\\)(\\*)\[(?=\[(?:\s*[@%&\\]|(?:\\.|[^\][\\])*(?:\|\s*[@%&\\]|$)))/g

/** `text` with no line GitLab runs as a quick action: a `/` that starts one is escaped. */
export const withoutQuickAction = (text: string): string => text.replace(/^([ \t]*)\//gm, "$1\\/")

/** Whether `line` may open an HTML block, in which Markdown reads no escape. */
export const opensHtmlBlock = (line: string): boolean => STARTS_HTML.test(line)

/** HTML blocks that last until their own end, over blank lines: how each starts, what ends it. */
const LASTING_HTML: ReadonlyArray<readonly [start: RegExp, end: RegExp]> = [
  [/<(?:script|pre|style|textarea)(?=[\s>]|$)/i, /<\/(?:script|pre|style|textarea)>/i],
  [/<!--/, /-->/],
  [/<\?/, /\?>/],
  [/<!\[CDATA\[/, /\]\]>/],
  [/<![A-Za-z]/, />/],
].map(([start, end]) => [new RegExp(`^${MARKS}${start?.source}`, "i"), end as RegExp] as const)

/** What the line that ends the HTML block `line` may open holds: a blank one for most. */
export const htmlBlockEndOf = (line: string): RegExp =>
  LASTING_HTML.find(([start]) => start.test(line))?.[1] ?? /^[ \t]*$/

/** What stands after the backslashes `slashes`, escaped by one more unless they escape it already. */
const escaped = (slashes: string, what: string): string =>
  `${slashes}${slashes.length % 2 === 1 ? "" : "\\"}${what}`

/** Whether `line` leaves a tag open, or may: one not closed on it, or whose quotes are not. */
export const opensTag = (line: string): boolean =>
  /<[A-Za-z/]/.test(
    line.replace(/<[A-Za-z/][^<>"']*(?:"[^"<>]*"[^<>"']*|'[^'<>]*'[^<>"']*)*>/g, ""),
  )

/** Whether the attributes of a tag of `line` may name someone, or make a table of code. */
const attributesAct = (line: string): boolean =>
  mayMention(line) || /table|\\/i.test(line) || opensTag(line)

/** `line` with no tag that would undo what is escaped, or name someone itself: its `<` is escaped. */
const withoutActingTag = (line: string): string => {
  const inert = (_: string, slashes: string) => escaped(slashes, "<")
  const still = line.replace(ACTING_TAG, inert)
  return attributesAct(line) ? still.replace(ATTRIBUTE_TAG, inert) : still
}

/** Whether `line` holds a tag that HTML reads what follows by, or that may name someone. */
export const hasActingTag = (line: string): boolean => withoutActingTag(line) !== line

/**
 * `line` with no `@` that names someone: each is escaped with a backslash, one written as a
 * character reference written as an `@` first. One right after a letter or a digit (an address)
 * mentions nobody, and one an odd run of backslashes escapes already: both stay as they are. A link
 * to one goes to `./@name` instead, an alert whose title may hold one is no longer an alert, code
 * that GitLab would render as a table stays code, and a tag that would undo these is escaped.
 */
export const withoutMention = (line: string): string =>
  withoutActingTag(withoutCodeTable(line))
    .replace(AT_REFERENCE, "@")
    .replace(ALERT, "$1\\[!")
    .replace(WIKI_LINK, (_, slashes: string) => escaped(slashes, "["))
    .replace(LINK_TO_AT, "$1./")
    .replace(DEFINED_AS_AT, "$1./")
    .replace(MENTION, (mention: string, slashes: string, at: number, whole: string) =>
      slashes === "" && /[A-Za-z0-9]/.test(whole[at - 1] ?? "") ? mention : escaped(slashes, "@"),
    )

/**
 * Whether `line` holds an `@` that may name someone where Markdown reads no escape (an HTML
 * block): any not right after a letter or a digit, escaped or not, or after a character reference
 * (`&copy@name`), or one encoded, as where a link goes.
 */
export const mayMention = (line: string): boolean =>
  /(?:^|[^A-Za-z0-9]|&#?[A-Za-z0-9]+)@|%40|&(?:#|percnt|commat)/i.test(line)

/** Whether `line` may be the edge of a table drawn with `+---+`. */
export const drawsTable = (line: string): boolean => line.replace(DRAWN_TABLE, "") !== line

/** Whether `line` ends where a link is about to say where it goes: on the next line. */
const LINK_OPEN = /\](?:\\?\(|:)\s*(?:<\s*)?$/
const LINKED_AT = new RegExp(`^(${MARKS}(?:<[ \\t]*)?)(?=[@%&\\\\])`)

/**
 * `line`, inert on its own, after `before`: a link left open there may go to what starts it.
 */
export const inertAfter = (before: string, line: string): string =>
  LINK_OPEN.test(before) ? line.replace(LINKED_AT, "$1./") : line

/** One line of what Daive posts, inert wherever it stands but in HTML already open (`inertOf`). */
export const inertLineOf = (line: string): string =>
  withoutMention(
    withoutQuickAction(line).replace(HTML_BLOCK, "$1\\<").replace(DRAWN_TABLE, "$1\\+"),
  )

/**
 * `text` as Daive posts it to GitLab: no line starts with `/`, which GitLab would run as a quick
 * action (`/approve`, `/merge`), and nothing names someone, a team or `@all`, whom GitLab would
 * notify (`withoutMention`). Escaped with a backslash, each shows as it is. No line opens an HTML
 * block either, where these escapes would not hold: its `<` is escaped too, as is the edge of a
 * drawn table, whose cells may hold one. Code is escaped too: telling it apart as GitLab does would
 * take Markdown's whole grammar, and a mistake would let a mention through.
 */
export const inertOf = (text: string): string => {
  const sent: Array<string> = []
  for (const line of text.split(/\r\n?|\n/)) {
    sent.push(inertAfter(sent.at(-1) ?? "", inertLineOf(line)))
  }
  return sent.join("\n")
}

/**
 * Whether a comment's text can name the file `path` in code (`` `src/a.ts` ``), where nothing of it
 * acts: no backtick ends the code, and no line break starts a line GitLab could run as a quick
 * action. Git takes both in a path, which whoever pushed the branch named.
 */
export const nameableInText = (path: string): boolean => !/[`\r\n]/.test(path)

/** `text` about the file `path`, without a line: the file named first. Only for a nameable path. */
export const textAboutFile = (path: string, text: string): string => `\`${path}\`\n\n${text}`
