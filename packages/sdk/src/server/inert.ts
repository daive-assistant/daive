/**
 * What a plugin sends to a service in someone's name, made inert (pure): a model wrote it, led by
 * what anyone wrote where it reads, so nothing in it may act with my rights. No `@` names someone, a
 * team or everyone, no address of someone's profile is left a link, and no line opens what Markdown
 * reads no escape in. Each plugin adds what is its service's own (`InertRules`): GitLab runs a line
 * that starts with `/` as a quick action, and renders some code as a table.
 *
 * Nearly everywhere, a backslash before an `@` is enough. What follows also holds where it is not:
 * where a link goes (a link to `@name` mentions, and loses the backslash), the title of an alert
 * (`> [!NOTE] @name`, read again without it), HTML (a block of it keeps the backslash and mentions,
 * and a `<select>` makes text of the code after it, where the backslash shows and mentions).
 *
 * A description written again over the one read (`inertUpdateOf`) sends the lines it already had as
 * they are when it is sure that they wake nothing up (`linePlacementOf`), and makes inert the others.
 */

/** What a service reads in a line that acts, beyond what every Markdown reads. */
export interface InertRules {
  /**
   * The line, with nothing of it that this service runs wherever it is outside closed code (GitLab:
   * a `/` that starts a quick action, escaped). Applied to every line that leaves, but those in a
   * block of code that is closed for sure.
   */
  readonly outsideCode?: (line: string) => string
  /**
   * The line, before its mentions are escaped, with nothing of it that this service would read
   * otherwise than as Markdown does (GitLab: code it renders as a table, `json:table`).
   */
  readonly beforeMentions?: (line: string) => string
  /** Whether the attributes of a tag of the line may make it act for this service. */
  readonly tagsAct?: (line: string) => boolean
  /**
   * An address of someone's profile, which the service may make a mention of: each is put in code,
   * where it is no link. Its flags are kept, and it is looked for everywhere in the line.
   */
  readonly profiles?: RegExp
  /**
   * What an `@` that may name someone is written as, for a service that reads mentions once Markdown
   * took the backslash away (GitHub): the `@` and something that parts it from the name. A
   * backslash before it otherwise.
   */
  readonly at?: string
}

/**
 * An `@` written as an HTML character reference, `&#64;`, `&#x40;` or `&commat;`: Markdown makes it
 * an `@` before the service looks for mentions in the text. HTML takes a number without its `;` too.
 */
const AT_REFERENCE = /&(?:#0*64(?:;|(?!\d))|#[xX]0*40(?:;|(?![0-9a-fA-F]))|commat;)/g

/**
 * An `@`, after the backslashes before it. Whatever follows it, the service may read it as a
 * mention: of a name, of a team or `@all`, which Markdown may write from a character reference
 * (`@&#97;ll`) or an escape (`@\.name`) after it.
 */
const MENTION = /(?<!\\)(\\*)@/g

/**
 * What may stand before the text of a line: the marks of quotes, lists, notes and descriptions. The
 * source of a regular expression, for a plugin that looks for what starts a line of its own.
 */
export const LINE_MARKS = String.raw`[ \t\uFEFF]*(?:(?:>|(?:[-+*:~]|\d{1,9}[.)])(?=[ \t])|\[\^[^\]\s]*\]:)[ \t]*)*`
const MARKS = LINE_MARKS

/**
 * A `<` that starts a line, after its marks: it may open an HTML block, in which Markdown reads no
 * escape, so an escaped `@` would mention again.
 */
const HTML_BLOCK = new RegExp(`^(${MARKS})<`, "gm")
const STARTS_HTML = new RegExp(`^${MARKS}<`)

/** The title of an alert, `> [!NOTE] title`: the escapes in it are read twice. */
const ALERT = new RegExp(`^(${MARKS})\\[!(?=.*[@&%\\\\])`, "gm")

/** A tag after which HTML reads what follows otherwise: code there may become text. */
const ACTING_TAG =
  /(?<!\\)(\\*)<(?=(?:script|style|title|textarea|xmp|iframe|noembed|noframes|noscript|plaintext|select|frameset|template|svg|math)(?:[\s/>]|$))/gi

/** A tag that may link to a name, or render its code otherwise, by its attributes. */
const ATTRIBUTE_TAG = /(?<!\\)(\\*)<(?=(?:a|pre)(?:[\s/]|$))/gi

/** The edge of a table drawn with `+---+`, whose cells may hold blocks of HTML. */
const DRAWN_TABLE = new RegExp(`^(${MARKS})\\+(?=[-=:])`, "gm")

/**
 * Where a link goes, when it may be an `@`: written as one, escaped, or encoded. After `](`, also
 * escaped or written as references (a service may read the text it gives again, for links with
 * spaces), or after the `]:` of a definition, which holds nothing more but a title.
 */
const LINK_TO_AT =
  /((?:\]|&(?:#0*93|#x0*5d|rsqb|rbrack);?)(?:\\?\(|&(?:#0*40|#x0*28|lpar);?)\s*(?:<\s*)?)(?=[@%&\\])/gi
const DEFINED_AS_AT = /(\]:\s*(?:<\s*)?)(?=[@%&\\])(?=[^\s>\]]*>?[ \t]*(?:$|["'(]))/g

/** A wiki link that may go to an `@`, or that the line does not end: `[[@name]]`, `[[text|@name]]`. */
const WIKI_LINK = /(?<!\\)(\\*)\[(?=\[(?:\s*[@%&\\]|(?:\\.|[^\][\\])*(?:\|\s*[@%&\\]|$)))/g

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

/** `profiles`, looked for everywhere in a line. */
const everywhere = (profiles: RegExp): RegExp =>
  profiles.global
    ? new RegExp(profiles.source, profiles.flags)
    : new RegExp(profiles.source, `${profiles.flags}g`)

/** Whether `line` holds an address of someone's profile. */
const namesProfile = (line: string, rules: InertRules): boolean =>
  rules.profiles !== undefined && everywhere(rules.profiles).test(line)

/** Whether `line` may name someone where Markdown reads no escape: a mention, or a profile. */
const mayName = (line: string, rules: InertRules): boolean =>
  mayMention(line) || namesProfile(line, rules)

/** Whether the attributes of a tag of `line` may name someone, or make it act otherwise. */
const attributesAct = (line: string, rules: InertRules): boolean =>
  mayName(line, rules) || /\\/.test(line) || opensTag(line) || (rules.tagsAct?.(line) ?? false)

/** `line` with no tag that would undo what is escaped, or name someone itself: its `<` is escaped. */
const withoutActingTag = (line: string, rules: InertRules): string => {
  const inert = (_: string, slashes: string) => escaped(slashes, "<")
  const still = line.replace(ACTING_TAG, inert)
  return attributesAct(line, rules) ? still.replace(ATTRIBUTE_TAG, inert) : still
}

/** Whether `line` holds a tag that HTML reads what follows by, or that may name someone. */
export const hasActingTag = (line: string, rules: InertRules = {}): boolean =>
  withoutActingTag(line, rules) !== line

/** `address` in code, where it is no link: between more backticks than it holds in a row. */
const inCode = (address: string): string => {
  const ticks = "`".repeat(
    Math.max(0, ...(address.match(/`+/g) ?? []).map((run) => run.length)) + 1,
  )
  const pad = /^`|`$/.test(address) ? " " : ""
  return `${ticks}${pad}${address}${pad}${ticks}`
}

/** `line` with each address of someone's profile in code. */
const withoutProfile = (line: string, rules: InertRules): string =>
  rules.profiles === undefined ? line : line.replace(everywhere(rules.profiles), inCode)

/**
 * `line` with no `@` that names someone: each is escaped with a backslash, one written as a
 * character reference written as an `@` first. One right after a letter or a digit (an address)
 * mentions nobody, and one an odd run of backslashes escapes already: both stay as they are. A link
 * to one goes to `./@name` instead, an alert whose title may hold one is no longer an alert, a tag
 * that would undo these is escaped, and an address of someone's profile is put in code.
 */
export const withoutMention = (line: string, rules: InertRules = {}): string =>
  withoutProfile(
    withoutActingTag(rules.beforeMentions?.(line) ?? line, rules)
      .replace(AT_REFERENCE, "@")
      .replace(ALERT, "$1\\[!")
      .replace(WIKI_LINK, (_, slashes: string) => escaped(slashes, "["))
      .replace(LINK_TO_AT, "$1./")
      .replace(DEFINED_AS_AT, "$1./")
      .replace(MENTION, (mention: string, slashes: string, at: number, whole: string) =>
        slashes === "" && /[A-Za-z0-9]/.test(whole[at - 1] ?? "")
          ? mention
          : rules.at === undefined
            ? escaped(slashes, "@")
            : `${slashes}${rules.at}`,
      ),
    rules,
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

/** One line of what is sent, inert wherever it stands but in HTML already open (`inertOf`). */
export const inertLineOf = (line: string, rules: InertRules = {}): string =>
  withoutMention(
    (rules.outsideCode?.(line) ?? line).replace(HTML_BLOCK, "$1\\<").replace(DRAWN_TABLE, "$1\\+"),
    rules,
  )

/**
 * `text` as a plugin sends it: nothing names someone, a team or everyone, whom the service would
 * notify (`withoutMention`). Escaped with a backslash, each shows as it is. No line opens an HTML
 * block either, where these escapes would not hold: its `<` is escaped too, as is the edge of a
 * drawn table, whose cells may hold one. Code is escaped too: telling it apart as the service does
 * would take Markdown's whole grammar, and a mistake would let a mention through.
 */
export const inertOf = (text: string, rules: InertRules = {}): string => {
  const sent: Array<string> = []
  for (const line of text.split(/\r\n?|\n/)) {
    sent.push(inertAfter(sent.at(-1) ?? "", inertLineOf(line, rules)))
  }
  return sent.join("\n")
}

/**
 * Where the lines of a description stand, as far as it can be told for sure (pure): in code or in a
 * comment, where nothing acts, or in a block that reads the same wherever it is put. It is no
 * Markdown parser: a service's may have more than one can follow here, so it knows a few plain constructs,
 * anything else makes everything from its line on unsure, and the caller makes inert what is unsure.
 *
 * A block here is what stands between a line that starts at the margin after a blank one and the
 * next such line: whatever list or quote was open before it is closed there, so a service reads a
 * block the same whatever comes before or after it, as long as nothing that lasts past a blank line
 * is open: that is what this follows.
 */
export interface LinePlacement {
  /** Whether nothing can act on the line: it is in a closed block of code, or in a comment. */
  readonly quiet: (line: number) => boolean
  /**
   * Whether the line is in a block of code that is closed for sure, for whatever reads it: what a
   * service runs outside code (`InertRules.outsideCode`) is not read there.
   */
  readonly code: (line: number) => boolean
  /** The whole block the line is in; null when it cannot be told how it is read. */
  readonly block: (line: number) => string | null
  /** The lines that mention whoever they name for sure: plain text, outside code, links and HTML. */
  readonly mentioning: ReadonlySet<string>
  /** Whether it may define a link or a footnote, which changes how any `[…]` of it is read. */
  readonly defines: boolean
  /** Whether a line far below may change how one is read (front matter, math, a comment left open). */
  readonly reachesBack: boolean
}

/**
 * `rendered`: a block of code whose first line says more than its language, which a service may
 * render rather than show (as a table, its cells read as Markdown).
 */
type Region = "code" | "rendered" | "comment" | "indentedCode"

const isBlank = (line: string): boolean => /^[ \t]*$/.test(line)
const atMargin = (line: string): boolean => /^[^ \t]/.test(line)

/** Whether a new block starts at `line`, whatever was open before it. */
export const startsBlock = (lines: ReadonlyArray<string>, line: number): boolean =>
  isBlank(lines[line - 1] ?? "") && atMargin(lines[line] ?? "")

/** Front matter (`---`, `+++`, `;;;`) may make code of what follows, up to a line far below. */
const FRONT_MATTER = /^\s*(?:---|\+\+\+|;;;)/

/** Characters some readers of the text take for a line break, or for nothing at all. */
// biome-ignore lint/suspicious/noControlCharactersInRegex: they are what is looked for.
const UNUSUAL = /[\0-\x08\x0b-\x1f\x7f\x85\u2028\u2029\uFEFF]/

/** So many marks one into the other that a service gives up rendering, or counting references. */
const TOO_DEEP = /(?:[>*_~[(+-][ \t]?){200}/
const MANY = { references: 500, marks: 4000 }

/** A fence at the margin: its marks, then a language that holds no backtick. */
const FENCE = /^(`{3,}|~{3,})([^`]*)$/
/** A fence in a list item: its indent, then its marks. */
const INDENTED_FENCE = /^( +)(`{3,}|~{3,})[^`]*$/
/** A language that is one, and no instruction to render the code. */
const LANGUAGE = /^[ \t]*[\w+#.-]*[ \t]*$/

/** A comment at the margin, nothing after it: no `--` in it, which is not always read alike. */
const COMMENT_ALONE = /^<!--(?!-?>)(?:(?!--).)*-->[ \t]*$/
const COMMENT_START = /^<!--(?!-?>)(?:(?!--).)*$/
const COMMENT_END = /^(?:(?!--).)*-->[ \t]*$/

/** Tags that change nothing of what is read after them, closed or not, as long as they say no more. */
const HARMLESS_TAG =
  /<(?:details open|\/?(?:details|summary|br|hr|b|i|em|strong|sub|sup|p|div|span|ul|ol|li)(?: ?\/)?)>/gi
const AUTOLINK = /<https?:\/\/[^\s<>"'`\\]*>/g

/**
 * What lasts past the line it is on, once what surely does not is taken out: a tag, math, a quote
 * of several blocks, a table drawn with `+---+`, and a description, whose term is the block before.
 */
const LASTS = /<[A-Za-z/!?]|\$\$|^\s*>>>|^\s*\+[-=:]|^\s*[:~](?:\s|$)/

const ticksOf = (line: string): number => line.match(/`/g)?.length ?? 0

/** Whether the code of `line` is what stands between its backticks, two by two. */
const codeIsPlain = (line: string): boolean =>
  ticksOf(line) === 0 || (ticksOf(line) % 2 === 0 && !/``|[\\$]|\]\(|\]:/.test(line))

/** The line the fence at `start` is closed on, or null. */
const fenceEnd = (lines: ReadonlyArray<string>, start: number, marks: string): number | null => {
  const closing = new RegExp(`^ {0,3}${marks[0]}{${marks.length},}[ \\t]*$`)
  for (let at = start + 1; at < lines.length; at++) if (closing.test(lines[at] ?? "")) return at
  return null
}

/**
 * The line a fence in a list item is closed on, or null: at its own indent, with no line before it
 * that could end the item, so that it opens and closes there whatever the item is. Nor one that
 * would last if the fence were the text of a paragraph.
 */
const indentedFenceEnd = (
  lines: ReadonlyArray<string>,
  start: number,
  indent: string,
  marks: string,
): number | null => {
  const closing = new RegExp(`^${indent}${marks[0]}{${marks.length}}[ \\t]*$`)
  for (let at = start + 1; at < lines.length; at++) {
    const line = lines[at] ?? ""
    if (closing.test(line)) return at
    if (LASTS.test(line) || (!isBlank(line) && !line.startsWith(indent))) return null
  }
  return null
}

const commentEnd = (lines: ReadonlyArray<string>, start: number): number | null => {
  if (COMMENT_ALONE.test(lines[start] ?? "")) return start
  if (!COMMENT_START.test(lines[start] ?? "")) return null
  for (let at = start + 1; at < lines.length; at++) {
    const line = lines[at] ?? ""
    if (COMMENT_END.test(line)) return at
    if (line.includes("--")) return null
  }
  return null
}

/** The region that opens on the line `at`, if one does, and the line it is closed on. */
const regionAt = (
  lines: ReadonlyArray<string>,
  at: number,
): { readonly region: Region; readonly end: number } | null => {
  const line = lines[at] ?? ""
  const found = (region: Region, end: number | null) => (end === null ? null : { region, end })
  const fence = FENCE.exec(line)
  if (fence?.[1] !== undefined) {
    const region = LANGUAGE.test(fence[2] ?? "") ? "code" : "rendered"
    return found(region, fenceEnd(lines, at, fence[1]))
  }
  const indented = INDENTED_FENCE.exec(line)
  if (indented?.[1] !== undefined && indented[2] !== undefined) {
    return found("indentedCode", indentedFenceEnd(lines, at, indented[1], indented[2]))
  }
  return found("comment", commentEnd(lines, at))
}

/** The regions of `lines`, and the line from which nothing is sure. */
const regionsOf = (lines: ReadonlyArray<string>) => {
  const regions = new Map<number, Region>()
  // In the paragraph so far: whether it is HTML, where nothing else is read, and whether each code
  // of it closes on the line it opens.
  let inHtml = false
  let plainCode = true
  for (let at = 0; at < lines.length; at++) {
    const line = lines[at] ?? ""
    if (isBlank(line)) {
      inHtml = false
      plainCode = true
      continue
    }
    const opened = inHtml ? null : regionAt(lines, at)
    if (opened !== null) {
      for (let held = at; held <= opened.end; held++) regions.set(held, opened.region)
      at = opened.end
      plainCode ||= opened.region !== "indentedCode"
      continue
    }
    inHtml ||= opensHtmlBlock(line)
    plainCode &&= codeIsPlain(line)
    const rest = (inHtml || !plainCode ? line : line.replace(/`[^`]*`/g, ""))
      .replace(HARMLESS_TAG, "")
      .replace(AUTOLINK, "")
    if (LASTS.test(rest) || /```|~~~/.test(line)) return { regions, unsureFrom: at }
  }
  return { regions, unsureFrom: lines.length }
}

/** Whether `lines` are read as a whole: nothing in them changes how all of them are. */
const readsByBlocks = (lines: ReadonlyArray<string>): boolean => {
  const [first = "", second = ""] = lines.filter((line) => !isBlank(line))
  if (FRONT_MATTER.test(first) || (/coding:/.test(first) && FRONT_MATTER.test(second))) return false
  if (lines.some((line) => UNUSUAL.test(line) || TOO_DEEP.test(line))) return false
  const count = (what: RegExp) =>
    lines.reduce((sum, line) => sum + (line.match(what)?.length ?? 0), 0)
  return count(/[@[]|:\/\//g) <= MANY.references && count(/[<*_~]|www\./g) <= MANY.marks
}

/** What lasts until a line far below says otherwise, or does when one no longer does. */
const REACHES_BACK =
  /\$\$|^\s*>>>|<[!?]|<(?:script|style|title|textarea|xmp|iframe|noembed|noframes|noscript|plaintext|select|frameset|template|svg|math)(?:[\s/>]|$)/i

/** A table of HTML that is closed, and holds no other. What is loose in one left open moves out. */
const CLOSED_TABLE = /<table\b(?:(?!<\/?table\b)[\s\S])*<\/table>/gi

/**
 * A name a closing tag parts from a letter: one name with it, or two, as the tag closes something
 * open before the block or nothing at all.
 */
const PARTED = /<\/[^>]*>@|@[\w.-]*<\/[^>]*>[\w.-]/

/**
 * The lines of a block of text that start something of their own at the margin, whatever comes
 * before them: an item of a list, a title. The text between two is read on its own.
 */
const STARTS_TEXT = /^(?:[-+*] {1,3}(?=\S)|#{1,6} )/

/** What may keep an `@` of its paragraph from mentioning: code, HTML, links, math, a table. */
const NOT_PLAIN = /[`<>[\]$|{}]|:\/\/|www\.|[~%]"/i

/**
 * A line that is text wherever its paragraph is: no indent that could make code of it. Its mark of
 * a list and its box are no part of the text.
 */
const TEXT_LINE = /^ {0,3}(?:(?:[-+*]|\d{1,9}[.)]) {1,3})?(?:\[[ xX]\] )?(?=\S)/

/**
 * The `@`s of a line of text that name someone for sure, whatever is written around the line: the
 * name whole, and nothing beside it that could be a part of it (`_` may be, or may be emphasis).
 * Or after a letter or a digit: an address.
 */
const NAMES_FOR_SURE =
  /(^|[ (,*~"'])@[A-Za-z0-9]+(?:[._/-][A-Za-z0-9]+)*(?=$|[ ,;:!?)*~"']|\.(?: |$))|[A-Za-z0-9]@/g

const mentionsForSure = (line: string): boolean => {
  const start = TEXT_LINE.exec(line)
  if (start === null || /[\t\\]| {4}|&[#A-Za-z0-9]+/.test(line)) return false
  const text = line.slice(start[0].length)
  return text.includes("@") && !text.replace(NAMES_FOR_SURE, "").includes("@")
}

/** Where the `lines` of a description stand. */
export const linePlacementOf = (lines: ReadonlyArray<string>): LinePlacement => {
  const byBlocks = readsByBlocks(lines)
  const { regions, unsureFrom } = byBlocks
    ? regionsOf(lines)
    : { regions: new Map<number, Region>(), unsureFrom: 0 }

  // The block of each line, by the line it starts on.
  const starts: Array<number> = []
  const blocks = new Map<number, string>()
  for (let at = 0; at < lines.length; ) {
    let next = at + 1
    while (next < lines.length && (regions.has(next - 1) || !startsBlock(lines, next))) next++
    let end = next
    while (end > at && isBlank(lines[end - 1] ?? "")) end--
    const block = lines.slice(at, end).join("\n")
    if (next <= unsureFrom && !PARTED.test(block)) blocks.set(at, block)
    for (let held = at; held < next; held++) starts.push(at)
    at = next
  }
  const blockOf = (line: number) => blocks.get(starts[line] ?? -1) ?? null

  const mentioning = new Set<string>()
  let text: Array<string> = []
  const close = () => {
    const plain = !NOT_PLAIN.test(text.map((one) => one.replace(TEXT_LINE, "")).join("\n"))
    if (plain) for (const one of text) if (mentionsForSure(one)) mentioning.add(one)
    text = []
  }
  lines.forEach((line, at) => {
    // A footnote nothing refers to is not shown, and goes on over blank lines, up to its block's end.
    const block = blockOf(at)
    const apart = regions.has(at) || isBlank(line) || block === null || block.includes("[^")
    if (apart || STARTS_TEXT.test(line)) close()
    if (!apart) text.push(line)
  })
  close()

  // With an unpaired backtick, or a fence that is not a plain one at the margin, what is code for
  // Markdown may not be for what a service runs outside code.
  const plainFences = lines.every((line, at) =>
    regions.get(at) === "code"
      ? !line.startsWith("~~~") && (!line.includes("```") || /^```[^`]*$/.test(line))
      : ticksOf(line) % 2 === 0 && !line.includes("```"),
  )
  return {
    quiet: (line) => regions.get(line) === "code" || regions.get(line) === "comment",
    code: (line) => plainFences && regions.get(line) === "code",
    block: blockOf,
    mentioning,
    defines: lines.some((line) => line.includes("]:")),
    reachesBack:
      !byBlocks ||
      /<\/?table\b/i.test(lines.join("\n").replace(CLOSED_TABLE, "")) ||
      lines.some((line, at) => !regions.has(at) && (REACHES_BACK.test(line) || opensTag(line))),
  }
}

/** A text to write over the one read (`inertUpdateOf`). */
export type InertUpdate =
  | {
      readonly _tag: "Update"
      /** As it leaves. */
      readonly text: string
      /** The lines that are new or changed, as they leave. */
      readonly added: ReadonlyArray<string>
      /** The lines of the one read that are no longer in it, blank ones left out. */
      readonly removed: ReadonlyArray<string>
    }
  /** The same as the one read: nothing is sent. */
  | { readonly _tag: "Unchanged" }
  /**
   * A line inside an HTML block that a line already there opens, where Markdown reads no escape:
   * a new one, or one with an `@` that may not have mentioned anyone until now (the block itself
   * may have been in code), or a tag that would undo the escapes below it. A mention would notify.
   */
  | { readonly _tag: "InHtmlBlock"; readonly line: string }

const linesOf = (text: string): ReadonlyArray<string> => text.split(/\r?\n/)

/**
 * How many lines `after` starts with that `before` starts with too, up to the last place where both
 * start a new block or end: what comes next goes on with none of them.
 */
const sameStartOf = (before: ReadonlyArray<string>, after: ReadonlyArray<string>): number => {
  let same = 0
  while (same < before.length && before[same] === after[same]) same++
  const starts = (lines: ReadonlyArray<string>, at: number) =>
    lines.slice(at).every((line) => /^[ \t]*$/.test(line)) || startsBlock(lines, at)
  // Blank lines more or less change nothing: what one starts after them, the other may end with.
  const text = (lines: ReadonlyArray<string>, at: number) => {
    let next = at
    while (next < lines.length && /^[ \t]*$/.test(lines[next] ?? "")) next++
    return next
  }
  while (same > 0 && !(starts(before, text(before, same)) && starts(after, text(after, same))))
    same--
  return same
}

/**
 * `wanted` as it is written over `current`. What leaves mentions nobody `current` did not, and runs
 * nothing the service runs (`InertRules.outsideCode`): a service reads both in the whole text it is
 * sent, not in what changed.
 *
 * A new or changed line is made inert (`inertLineOf`). A line already in `current` is sent as it is
 * when that is sure to wake nothing up, as the lines around it may have changed what it is (a
 * mention between fences that are gone notifies):
 *
 * - it is in closed code, or in a comment, as it leaves;
 * - or its mentions notified already: it was plain text;
 * - or the whole block it is in is one of `current`, so it is read as it was;
 * - or nothing changed above it nor in its block, and nothing below can change how it is read.
 *
 * Otherwise its mentions are escaped, and its addresses of profiles put in code. And what the
 * service runs outside code is made inert wherever the line is not in closed code: what is still
 * there is what the service did not run when it was written (GitLab's `/merge` before the merge
 * request could merge), and would run now, with my rights.
 *
 * A line inside an HTML block that a line already there opens, where escapes do not hold, is
 * refused when it is new, or holds an `@`, a profile or a tag (`<select>`) that would have to be
 * made inert.
 */
export const inertUpdateOf = (
  current: string,
  wanted: string,
  rules: InertRules = {},
): InertUpdate => {
  const outsideCode = (line: string) => rules.outsideCode?.(line) ?? line
  const before = linesOf(current)
  const after = linesOf(wanted)
  if (before.join("\n") === after.join("\n")) return { _tag: "Unchanged" }
  const left = new Map<string, number>()
  for (const line of before) left.set(line, (left.get(line) ?? 0) + 1)
  const drafted = after.map((line) => {
    const count = left.get(line) ?? 0
    if (count > 0) left.set(line, count - 1)
    return count > 0
      ? { line, kept: true }
      : { line: inertLineOf(line, rules), kept: false, from: line }
  })
  const lines = drafted.map((one) => one.line)
  const was = linePlacementOf(before)
  const is = linePlacementOf(lines)
  const blocks = new Set(before.map((_, at) => was.block(at)))
  const same = sameStartOf(before, lines)
  const readAsItWas = (at: number): boolean => {
    const block = is.block(at)
    const asBefore =
      (block !== null && blocks.has(block)) || (at < same && !was.reachesBack && !is.reachesBack)
    return asBefore && !((was.defines || is.defines) && (block ?? "[").includes("["))
  }
  const drawn = lines.some(drawsTable)
  // A cell of a drawn table is read on its own, its first line after the bar: it may hold HTML, or
  // an alert, where an escape would not hold.
  const inCell = (line: string) => drawn && /\|.*[<[]/.test(line)
  const sent: Array<string> = []
  let htmlEnd: RegExp | null = null
  for (const [at, { line, kept, from }] of drafted.entries()) {
    const readsAsItWas = kept && readAsItWas(at)
    if (is.quiet(at)) {
      sent.push(is.code(at) || !kept ? line : outsideCode(line))
      continue
    }
    const inHtml = htmlEnd !== null || inCell(line)
    if (kept) {
      const asItIs = readsAsItWas || was.mentioning.has(line)
      const acts = () => mayName(line, rules) || hasActingTag(line, rules)
      if (!asItIs && (inHtml || opensHtmlBlock(line)) && acts()) {
        return { _tag: "InHtmlBlock", line }
      }
      const still = outsideCode(line)
      sent.push(asItIs ? still : inertAfter(sent.at(-1) ?? "", withoutMention(still, rules)))
    } else {
      if (inHtml && line.trim() !== "") return { _tag: "InHtmlBlock", line: from ?? line }
      sent.push(inertAfter(sent.at(-1) ?? "", line))
    }
    if (htmlEnd === null && opensHtmlBlock(line)) htmlEnd = htmlBlockEndOf(line)
    if (htmlEnd?.test(line)) htmlEnd = null
  }
  const added = drafted.flatMap(({ kept }, at) => (kept ? [] : [sent[at] ?? ""]))
  const removed = [...left].flatMap(([line, count]) =>
    line.trim() === "" ? [] : Array.from({ length: count }, () => line),
  )
  return { _tag: "Update", text: sent.join("\n"), added, removed }
}
