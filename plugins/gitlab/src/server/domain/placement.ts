import { opensHtmlBlock, opensTag } from "./inert.ts"

/**
 * Where the lines of a description stand, as far as it can be told for sure (pure): in code or in a
 * comment, where nothing acts, or in a block that reads the same wherever it is put. It is no
 * Markdown parser: GitLab's has more than one can follow here, so it knows a few plain constructs,
 * anything else makes everything from its line on unsure, and the caller makes inert what is unsure.
 *
 * A block here is what stands between a line that starts at the margin after a blank one and the
 * next such line: whatever list or quote was open before it is closed there, so GitLab reads a
 * block the same whatever comes before or after it, as long as nothing that lasts past a blank line
 * is open: that is what this follows.
 */
export interface Placement {
  /** Whether nothing can act on the line: it is in a closed block of code, or in a comment. */
  readonly quiet: (line: number) => boolean
  /** Whether GitLab reads no quick action on the line for sure: a closed block of code. */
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

/** `table`: code that GitLab may render as a table, and its cells as Markdown (`json:table`). */
type Region = "code" | "table" | "comment" | "indentedCode"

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

/** So many marks one into the other that GitLab gives up rendering, or counting references. */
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
    const region = LANGUAGE.test(fence[2] ?? "") ? "code" : "table"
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
export const placementOf = (lines: ReadonlyArray<string>): Placement => {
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
  // Markdown may not be for what looks for quick actions.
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
