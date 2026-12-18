/**
 * The rules that keep Markdown safe and the small tree transforms it needs, without React: what a
 * link may point at, GitHub alerts, references turned into chips, heading ids.
 */
import GithubSlugger from "github-slugger"

/** What a link may open: the web (`http`, `https`) and the app's own routes (`#/…`, `#anchor`). */
export const safeHref = (
  href: string,
  resolveLink?: ((href: string) => string | null) | undefined,
): string | null => {
  const trimmed = href.trim()
  if (/^https?:\/\//i.test(trimmed)) return trimmed
  if (trimmed.startsWith("#")) return trimmed
  if (resolveLink === undefined) return null
  const resolved = resolveLink(trimmed)
  if (resolved === null) return null
  // What the resolver returns obeys the same rule, plus same-origin paths (`/docs/…` assets).
  if (/^https?:\/\//i.test(resolved) || resolved.startsWith("#")) return resolved
  if (resolved.startsWith("/") && !resolved.startsWith("//")) return resolved
  return null
}

/**
 * What a docs image may load: only what `resolveLink` turns into a same-origin path (the docs'
 * own folder); never a remote image.
 */
export const safeImageSrc = (
  src: string,
  resolveLink?: ((href: string) => string | null) | undefined,
): string | null => {
  if (resolveLink === undefined) return null
  const resolved = resolveLink(src.trim())
  return resolved?.startsWith("/") === true && !resolved.startsWith("//") ? resolved : null
}

/** Whether a link leaves the app (opens in a new tab, with an external mark). */
export const isExternal = (href: string): boolean => /^https?:\/\//i.test(href)

/** Cuts a source at `max` characters, at the last space before it when one is near. */
export const cutSource = (
  source: string,
  max: number | undefined,
): { readonly text: string; readonly cut: boolean } => {
  if (max === undefined || source.length <= max) return { text: source, cut: false }
  const head = source.slice(0, max)
  const space = head.lastIndexOf(" ")
  return { text: space > max * 0.8 ? head.slice(0, space) : head, cut: true }
}

export type AlertKind = "note" | "tip" | "important" | "warning" | "caution"
const ALERT = /^\[!(note|tip|important|warning|caution)\]\s*/i

/** The few mdast fields these transforms read and write. */
interface MdNode {
  type: string
  value?: string
  depth?: number
  children?: Array<MdNode>
  data?: { hName?: string; hProperties?: Record<string, unknown> }
}

const textOf = (node: MdNode): string => node.value ?? (node.children ?? []).map(textOf).join("")

/** `> [!note]` blockquotes become `aside` callouts (GitHub and GitLab alerts). */
export const remarkAlerts = () => (tree: unknown) => {
  const walk = (node: MdNode) => {
    if (node.type === "blockquote") {
      const first = node.children?.[0]
      const text = first?.type === "paragraph" ? first.children?.[0] : undefined
      const match = text?.type === "text" ? ALERT.exec(text.value ?? "") : null
      if (match !== null && text !== undefined && first !== undefined) {
        text.value = (text.value ?? "").slice(match[0].length)
        if (text.value === "" && first.children !== undefined) {
          first.children.shift()
          // A line break after the marker leaves an empty break first: drop it too.
          if (first.children[0]?.type === "break") first.children.shift()
        }
        node.data = {
          hName: "aside",
          hProperties: { dataAlert: (match[1] ?? "note").toLowerCase() },
        }
      }
    }
    for (const child of node.children ?? []) walk(child)
  }
  walk(tree as MdNode)
}

/** Heading ids, as the docs index computes them (`github-slugger`), for anchors. */
export const remarkHeadingIds = () => (tree: unknown) => {
  const slugger = new GithubSlugger()
  const walk = (node: MdNode) => {
    if (node.type === "heading") {
      node.data = {
        ...node.data,
        hProperties: { ...node.data?.hProperties, id: slugger.slug(textOf(node)) },
      }
    }
    for (const child of node.children ?? []) walk(child)
  }
  walk(tree as MdNode)
}

export interface ReferenceMatch<C> {
  readonly start: number
  readonly end: number
  readonly chip: C
}

/**
 * Text that names references (`team/api!42`) becomes chips: each match is cut out of its text
 * node into a `span` carrying the chip's index in `chips`. Code and links are left alone.
 */
export const remarkReferences =
  <C>(find: (text: string) => ReadonlyArray<ReferenceMatch<C>>, chips: Array<C>) =>
  () =>
  (tree: unknown) => {
    const walk = (node: MdNode) => {
      if (node.children === undefined || node.type === "link" || node.type === "linkReference") {
        return
      }
      node.children = node.children.flatMap((child): Array<MdNode> => {
        if (child.type !== "text" || child.value === undefined) {
          walk(child)
          return [child]
        }
        const value = child.value
        const matches = [...find(value)]
          .filter(
            (match) => match.start >= 0 && match.end <= value.length && match.start < match.end,
          )
          .sort((a, b) => a.start - b.start)
        if (matches.length === 0) return [child]
        const parts: Array<MdNode> = []
        let at = 0
        for (const match of matches) {
          if (match.start < at) continue
          if (match.start > at) parts.push({ type: "text", value: value.slice(at, match.start) })
          chips.push(match.chip)
          parts.push({
            type: "daiveReference",
            data: { hName: "span", hProperties: { dataReference: String(chips.length - 1) } },
            children: [{ type: "text", value: value.slice(match.start, match.end) }],
          })
          at = match.end
        }
        if (at < value.length) parts.push({ type: "text", value: value.slice(at) })
        return parts
      })
    }
    walk(tree as MdNode)
  }

/** A fence that opens a code block: its character, its length, and how far it is indented. */
interface Fence {
  readonly char: "`" | "~"
  readonly length: number
  /** A block cut just after it closes: it stands at the top level, out of any list. */
  readonly cuttable: boolean
}

const FENCE = /^( {0,3})(`{3,}|~{3,})(.*)$/
const LIST_ITEM = /^ {0,3}(?:[-+*]|\d{1,9}[.)])(?:[ \t]|$)/
const DEFINITION = /^ {0,3}\[[^\]^][^\]]*\]:\s*\S/
const QUOTED_DEFINITION = /^ {0,3}>.*\[[^\]^][^\]]*\]:\s*\S/
/** A title on the line after a definition: copying the definition alone would lose it. */
const TITLE_LINE = /^\s+["'(]/
const HTML_START = /^ {0,3}</
const BLANK = /^[ \t]*$/

/** Columns of indentation, a tab to the next multiple of four. */
const indentOf = (line: string): number => {
  let columns = 0
  for (const char of line) {
    if (char === " ") columns += 1
    else if (char === "\t") columns += 4 - (columns % 4)
    else break
  }
  return columns
}

const fenceOpening = (line: string, inList: boolean): Fence | null => {
  const match = FENCE.exec(line)
  if (match === null) return null
  const marks = match[2] ?? ""
  const char = marks[0] === "~" ? "~" : "`"
  // A backtick fence's info string has no backtick.
  if (char === "`" && (match[3] ?? "").includes("`")) return null
  return { char, length: marks.length, cuttable: !inList || (match[1] ?? "") === "" }
}

const closes = (line: string, fence: Fence): boolean => {
  const match = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(line)
  const marks = match?.[1]
  return marks !== undefined && marks[0] === fence.char && marks.length >= fence.length
}

/** The lines of a text, each with where it starts and whether a line break ends it. */
const linesOf = (source: string) => {
  const lines: Array<{ readonly text: string; readonly start: number; readonly ended: boolean }> =
    []
  let start = 0
  while (start <= source.length) {
    const end = source.indexOf("\n", start)
    if (end < 0) {
      if (start < source.length) lines.push({ text: source.slice(start), start, ended: false })
      break
    }
    lines.push({ text: source.slice(start, end), start, ended: true })
    start = end + 1
  }
  return lines
}

/**
 * The link definitions of a text (`[1]: https://…`, with a title on the line after it), outside
 * its code, the first of each label alone, as the whole text reads them; `null` when one of them
 * could not be copied faithfully (a definition in a quote, or right under a heading).
 */
const definitionsOf = (source: string): string | null => {
  const found: Array<string> = []
  const labels = new Set<string>()
  let fence: Fence | null = null
  let previous: "blank" | "definition" | "duplicate" | "other" = "blank"
  for (const line of linesOf(source)) {
    if (fence !== null) {
      if (line.ended && closes(line.text, fence)) fence = null
      previous = "other"
      continue
    }
    if (BLANK.test(line.text)) {
      previous = "blank"
      continue
    }
    if (QUOTED_DEFINITION.test(line.text)) return null
    if ((previous === "definition" || previous === "duplicate") && TITLE_LINE.test(line.text)) {
      if (previous === "definition") found[found.length - 1] += `\n${line.text}`
      continue
    }
    if (DEFINITION.test(line.text)) {
      if (previous === "other") return null
      const label = (/\[([^\]]*)\]/.exec(line.text)?.[1] ?? "").trim().toLowerCase()
      previous = labels.has(label) ? "duplicate" : "definition"
      if (previous === "definition") found.push(line.text)
      labels.add(label)
      continue
    }
    fence = fenceOpening(line.text, false)
    previous = "other"
  }
  return found.join("\n")
}

/**
 * The blocks of a text still written that can no longer change, the end that may, and every link
 * definition of the whole text. Joined, `done` and `tail` are `source`.
 *
 * A block ends at a blank line out of a fenced code block, when the line after it is neither the
 * rest of a list nor indented code, or just after the line that closes a code block of the top
 * level. In doubt nothing is cut: nothing after a line of raw HTML, and a note (`[^`) or a
 * definition that cannot be copied (in a quote, under a heading) keeps the text whole (the blocks cut before it are read again
 * as one), slower and never wrong.
 */
export const splitStable = (
  source: string,
): {
  readonly done: ReadonlyArray<string>
  readonly tail: string
  readonly definitions: string
} => {
  const definitions = definitionsOf(source)
  const lines = linesOf(source)
  if (definitions === null || source.includes("[^")) {
    return { done: [], tail: source, definitions: definitions ?? "" }
  }
  const cuts: Array<number> = []
  let fence: Fence | null = null
  let inList = false
  let content = false
  let blankAfter = false
  for (const line of lines) {
    if (fence !== null) {
      if (line.ended && closes(line.text, fence)) {
        const cuttable = fence.cuttable
        fence = null
        if (cuttable) {
          cuts.push(line.start + line.text.length + 1)
          inList = false
          content = false
        }
      }
      continue
    }
    if (BLANK.test(line.text)) {
      if (line.ended && content) blankAfter = true
      continue
    }
    // The line after a blank one tells whether the block before it is over: only once it is whole.
    if (!line.ended) break
    if (blankAfter) {
      blankAfter = false
      const indent = indentOf(line.text)
      const goesOn = indent >= 4 || (inList && (indent > 0 || LIST_ITEM.test(line.text)))
      if (!goesOn) {
        cuts.push(line.start)
        inList = false
        content = false
      }
    }
    // Raw HTML may run over blank lines: nothing is cut from there on.
    if (HTML_START.test(line.text)) break
    if (LIST_ITEM.test(line.text)) inList = true
    content = true
    fence = fenceOpening(line.text, inList)
  }
  const done: Array<string> = []
  let from = 0
  for (const cut of cuts) {
    if (cut > from && cut <= source.length) {
      done.push(source.slice(from, cut))
      from = cut
    }
  }
  return { done, tail: source.slice(from), definitions }
}

/**
 * A block of `splitStable` with the definitions of the whole text before it: a label defined
 * twice reads its first definition, in the block as in the whole text.
 */
export const withDefinitions = (block: string, definitions: string): string =>
  definitions === "" ? block : `${definitions}\n\n${block}`
