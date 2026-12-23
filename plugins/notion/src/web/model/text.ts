/**
 * The text of a page as Daive shows it, pure: Notion's own Markdown (`markdown_version` 2) turned
 * into plain Markdown. Its tags become what Markdown has (a callout is a quote, a toggle a list
 * item), what Markdown cannot say becomes a link to the page in Notion, and so does an image,
 * whose address expires and whose display would call it. Nothing is dropped in silence, and
 * nothing here is ever written back: what Claude quotes is Notion's own text.
 */

/** The words the text needs, already in the reader's language. */
export interface TextWords {
  /** « Not shown here, open in Notion ». */
  readonly notShown: string
  /** « Image, open in Notion ». */
  readonly image: string
  readonly untitled: string
  readonly mention: (name: string) => string
  readonly range: (start: string, end: string) => string
}

export interface ShownText {
  readonly markdown: string
  /** How many blocks became « Not shown here ». */
  readonly notShown: number
}

type Node =
  /** Markdown as it is. */
  | { readonly _tag: "Text"; readonly text: string }
  /** Code, a fence or an inline span: never read. */
  | { readonly _tag: "Code"; readonly text: string }
  | { readonly _tag: "Image" }
  | {
      readonly _tag: "Tag"
      readonly name: string
      readonly attributes: Readonly<Record<string, string>>
      readonly children: ReadonlyArray<Node>
      /** What is between its tags, as written. */
      readonly inner: string
    }

const TAG =
  /<(\/?)([a-z][a-z0-9_-]*)((?:\s+[a-zA-Z_:][\w:.-]*(?:\s*=\s*(?:"[^"]*"|'[^']*'))?)*)\s*(\/?)>/y
const ATTRIBUTE = /([a-zA-Z_:][\w:.-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'))?/g
const IMAGE =
  /!\[(?:\\.|[^\]\\\n])*\]\((?:<[^>\n]*>|(?:\\.|[^()\s\\]|\([^()\s]*\))*)(?:\s+(?:"[^"\n]*"|'[^'\n]*'))?\s*\)/y
const FENCE = /([ \t]*)(`{3,}|~{3,})[^\n]*(?:\n|$)/y
const EQUATION = /([ \t]*)\$\$[ \t]*\n([\s\S]*?)\n[ \t]*\$\$[ \t]*(?=\n|$)/y

/** The tags that never have a content, closed or not. */
const VOID: ReadonlySet<string> = new Set(["br", "col"])

const ENTITIES: Readonly<Record<string, string>> = {
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&#39;": "'",
  "&amp;": "&",
}
const decoded = (text: string): string =>
  text.replace(/&(?:lt|gt|quot|#39|amp);/g, (one) => ENTITIES[one] ?? one)

const attributesOf = (source: string): Readonly<Record<string, string>> =>
  Object.fromEntries(
    [...source.matchAll(ATTRIBUTE)].map((match) => [
      match[1] ?? "",
      decoded(match[2] ?? match[3] ?? ""),
    ]),
  )

const matchAt = (pattern: RegExp, source: string, at: number): RegExpExecArray | null => {
  pattern.lastIndex = at
  return pattern.exec(source)
}

/** Where a fence opened at `at` ends: its closing line, or the end of the text. */
const fenceEnd = (source: string, from: number, mark: string): number => {
  let at = from
  while (at < source.length) {
    const next = source.indexOf("\n", at)
    const end = next === -1 ? source.length : next
    const line = source.slice(at, end).trim()
    if (line.length >= mark.length && line === (mark[0] ?? "").repeat(line.length)) return end
    at = end + 1
  }
  return source.length
}

/** An open tag whose end is not read yet. */
interface Open {
  readonly name: string
  readonly attributes: Readonly<Record<string, string>>
  readonly children: Array<Node>
  /** Where its content starts, and the tag itself. */
  readonly start: number
  readonly tag: string
}

/** `source` as a tree of its tags. One that never closes is text, and so is a close alone. */
const parse = (source: string): ReadonlyArray<Node> => {
  const root: Array<Node> = []
  const stack: Array<Open> = []
  let text = ""
  const into = () => stack.at(-1)?.children ?? root
  const flush = () => {
    if (text !== "") into().push({ _tag: "Text", text })
    text = ""
  }
  /** The open tags above `depth` never closed: they stay as text, before what they held. */
  const abandon = (depth: number) => {
    flush()
    while (stack.length > depth) {
      const open = stack.pop()
      if (open === undefined) return
      into().push({ _tag: "Text", text: `\\${open.tag}` }, ...open.children)
    }
  }
  let at = 0
  while (at < source.length) {
    if (at === 0 || source[at - 1] === "\n") {
      const fence = matchAt(FENCE, source, at)
      if (fence !== null) {
        const end = fenceEnd(source, at + fence[0].length, fence[2] ?? "```")
        flush()
        into().push({ _tag: "Code", text: source.slice(at, end) })
        at = end
        continue
      }
      const equation = matchAt(EQUATION, source, at)
      if (equation !== null) {
        flush()
        into().push({ _tag: "Code", text: fenced(equation[2] ?? "", equation[1] ?? "") })
        at += equation[0].length
        continue
      }
    }
    const char = source[at] ?? ""
    if (char === "\\") {
      text += source.slice(at, at + 2)
      at += 2
      continue
    }
    if (char === "`") {
      let run = 1
      while (source[at + run] === "`") run++
      const mark = "`".repeat(run)
      const close = closingRun(source, at + run, mark)
      if (close === -1) {
        text += mark
        at += run
      } else {
        flush()
        into().push({ _tag: "Code", text: source.slice(at, close + run) })
        at = close + run
      }
      continue
    }
    if (char === "!") {
      const image = matchAt(IMAGE, source, at)
      if (image !== null) {
        flush()
        into().push({ _tag: "Image" })
        at += image[0].length
        continue
      }
    }
    if (char === "<") {
      const tag = matchAt(TAG, source, at)
      if (tag !== null) {
        const [whole, slash, name = "", attributes = "", selfClosed] = tag
        if (slash === "/") {
          const depth = stack.findLastIndex((open) => open.name === name)
          if (depth !== -1) {
            abandon(depth + 1)
            const open = stack.pop()
            if (open !== undefined) {
              into().push({
                _tag: "Tag",
                name,
                attributes: open.attributes,
                children: open.children,
                inner: source.slice(open.start, at),
              })
            }
          } else text += `\\${whole}`
        } else if (selfClosed === "/" || VOID.has(name)) {
          flush()
          into().push({
            _tag: "Tag",
            name,
            attributes: attributesOf(attributes),
            children: [],
            inner: "",
          })
        } else {
          flush()
          stack.push({
            name,
            attributes: attributesOf(attributes),
            children: [],
            start: at + whole.length,
            tag: whole,
          })
        }
        at += whole.length
        continue
      }
    }
    text += char
    at++
  }
  abandon(0)
  return root
}

/** The run of exactly `mark` that ends an inline code, before the paragraph does; -1 for none. */
const closingRun = (source: string, from: number, mark: string): number => {
  const blank = source.indexOf("\n\n", from)
  const end = blank === -1 ? source.length : blank
  let at = source.indexOf(mark, from)
  while (at !== -1 && at < end) {
    let run = mark.length
    while (source[at + run] === "`") run++
    if (run === mark.length) return at
    at = source.indexOf(mark, at + run)
  }
  return -1
}

const fenced = (code: string, indent = ""): string => {
  const longest = Math.max(2, ...[...code.matchAll(/`+/g)].map((run) => run[0].length))
  const mark = "`".repeat(longest + 1)
  return `${indent}${mark}\n${code}\n${indent}${mark}`
}

/** Text shown as it is written, whatever it holds. */
const literal = (text: string): string =>
  decoded(text)
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[\\`*_~[\]<>|$]/g, "\\$&")

/** A link to an address of the web; its label alone for any other. `label` is Markdown already. */
const link = (label: string, address: string): string =>
  /^https?:\/\//i.test(address)
    ? `[${label}](<${address.replace(/[<>\s\\]/g, (one) => encodeURIComponent(one))}>)`
    : label

/** A mark around a text, its outer spaces left outside, as Markdown wants them. */
const marked = (text: string, mark: string): string => {
  const inside = text.trim()
  if (inside === "") return text
  const start = text.indexOf(inside)
  return `${text.slice(0, start)}${mark}${inside}${mark}${text.slice(start + inside.length)}`
}

/** `text` without the indent all its lines after the first share, and without its outer blanks. */
const dedented = (text: string): string => {
  const lines = text
    .replace(/^(?:[ \t]*\n)+/, "")
    .trimEnd()
    .split("\n")
  const indents = lines
    .filter((line, index) => line.trim() !== "" && (index > 0 || /^[ \t]/.test(line)))
    .map((line) => /^[ \t]*/.exec(line)?.[0].length ?? 0)
  const shared = indents.length === 0 ? 0 : Math.min(...indents)
  return lines.map((line) => (/^[ \t]/.test(line) ? line.slice(shared) : line)).join("\n")
}

const prefixed = (text: string, first: string, rest: string): string =>
  text
    .split("\n")
    .map((line, index) => (index === 0 ? first : line === "" ? rest.trimEnd() : rest) + line)
    .join("\n")

/** A text and what is under it: the first paragraph, then the rest. */
const titled = (text: string): readonly [string, string] => {
  const at = text.search(/\n[ \t]*\n/)
  return at === -1 ? [text, ""] : [text.slice(0, at), text.slice(at).trim()]
}

/** A person, a group or an agent; anything else a mention names has an address of its own. */
const SOMEONE = /^(?:user|group|agent):\/\//

/** The tags that only hold other blocks: their content is shown, one after the other. */
const HOLDERS: ReadonlySet<string> = new Set([
  "columns",
  "column",
  "tabs",
  "tab",
  "mail",
  "synced-block",
  "synced-block-reference",
  "meeting-notes",
  "meeting-notes-section-notes",
  "meeting-notes-section-summary",
])

/** What is written in the flow of a text; every other tag is a block. */
const INLINE: ReadonlySet<string> = new Set([
  "b",
  "i",
  "s",
  "u",
  "span",
  "br",
  "mention",
  "date",
  "link-preview",
])

/** `markdown` as Daive shows it; `url` is the address of the page in Notion. */
export const shownText = (markdown: string, url: string, words: TextWords): ShownText => {
  let notShown = 0

  const missing = (caption: string): string => {
    notShown++
    const label = literal(caption)
    return `${label === "" ? "" : `${label} · `}${link(words.notShown, url)}`
  }

  const inline = (tag: Extract<Node, { readonly _tag: "Tag" }>): string => {
    const { name, attributes } = tag
    switch (name) {
      case "b":
        return marked(render(tag.children), "**")
      case "i":
        return marked(render(tag.children), "*")
      case "s":
        return marked(render(tag.children), "~~")
      case "br":
        return "\\\n"
      case "mention": {
        const address = attributes.url ?? ""
        const label = literal(tag.inner)
        if (SOMEONE.test(address)) return literal(words.mention(decoded(tag.inner).trim()))
        return link(label === "" ? literal(words.untitled) : label, address)
      }
      case "date": {
        const at = (day: string | undefined, time: string | undefined) =>
          [day ?? "", time ?? ""].filter((part) => part !== "").join(" ")
        const start = at(attributes.start, attributes["start-time"])
        const end = at(attributes.end, attributes["end-time"])
        return literal(end === "" ? start : words.range(start, end))
      }
      case "link-preview":
        return link(literal(attributes.url ?? ""), attributes.url ?? "")
      default:
        return render(tag.children)
    }
  }

  const block = (tag: Extract<Node, { readonly _tag: "Tag" }>): string => {
    const { name, attributes } = tag
    const body = () => dedented(render(tag.children))
    const heading = /^h([1-4])$/.exec(name)?.[1]
    if (heading !== undefined) return `${"#".repeat(Number(heading))} ${body()}`
    if (HOLDERS.has(name)) return body()
    switch (name) {
      case "p":
        return body()
      case "quote":
        return prefixed(body(), "> ", "> ")
      case "callout": {
        // An icon of Notion's own is an address or a name: only an emoji is shown.
        const icon = /\p{Extended_Pictographic}/u.test(attributes.icon ?? "")
          ? `${attributes.icon} `
          : ""
        return prefixed(`${icon}${body()}`, "> ", "> ")
      }
      case "toggle": {
        const [title, under] = titled(body())
        const level = /^h([1-4])$/.exec(attributes.heading ?? "")?.[1]
        return level === undefined
          ? prefixed(under === "" ? title : `${title}\n\n${under}`, "- ", "  ")
          : `${"#".repeat(Number(level))} ${title}\n\n${under}`
      }
      case "ul":
      case "ol": {
        const items = tag.children.filter(
          (one): one is Extract<Node, { readonly _tag: "Tag" }> =>
            one._tag === "Tag" && one.name === "li",
        )
        return items
          .map((item, index) => {
            const mark = name === "ul" ? "- " : `${index + 1}. `
            return prefixed(dedented(render(item.children)), mark, " ".repeat(mark.length))
          })
          .join("\n")
      }
      case "todo":
        return prefixed(body(), attributes.checked === "true" ? "- [x] " : "- [ ] ", "  ")
      case "equation":
        return fenced(decoded(tag.inner).trim())
      case "table-of-contents":
        return ""
      case "page":
      case "folder":
      case "database": {
        const label = literal(tag.inner)
        return link(label === "" ? literal(words.untitled) : label, attributes.url ?? url)
      }
      case "image":
        return link(words.image, url)
      case "bookmark":
      case "embed": {
        const address = attributes.source ?? attributes.url ?? ""
        if (!/^https?:\/\//i.test(address)) return missing(tag.inner)
        const label = literal(tag.inner)
        return link(label === "" ? literal(address) : label, address)
      }
      case "table":
        return table(tag)
      default:
        return missing(MEDIA.has(name) ? tag.inner : "")
    }
  }

  const table = (tag: Extract<Node, { readonly _tag: "Tag" }>): string => {
    const tags = (nodes: ReadonlyArray<Node>, ...names: ReadonlyArray<string>) =>
      nodes.filter(
        (one): one is Extract<Node, { readonly _tag: "Tag" }> =>
          one._tag === "Tag" && names.includes(one.name),
      )
    const rows = tags(tag.children, "tr").map((row) =>
      tags(row.children, "td", "th").map((cell) =>
        render(cell.children)
          .replace(/\\\n/g, " ")
          .replace(/\s+/g, " ")
          .trim()
          .replace(/(?<!\\)\|/g, "\\|"),
      ),
    )
    const width = Math.max(0, ...rows.map((row) => row.length))
    if (width === 0) return ""
    const line = (cells: ReadonlyArray<string>) =>
      `| ${Array.from({ length: width }, (_, at) => cells[at] ?? "").join(" | ")} |`
    const [head, ...rest] = tag.attributes["header-row"] === "true" ? rows : [[], ...rows]
    return [
      line(head ?? []),
      `|${" --- |".repeat(width)}`,
      ...rest.map((cells) => line(cells)),
    ].join("\n")
  }

  /** The nodes one after the other, each block on its own lines, at the indent it was written at. */
  const render = (nodes: ReadonlyArray<Node>): string => {
    let out = ""
    /** The text that follows a block starts on a line of its own. */
    let ended = false
    for (const node of nodes) {
      if (node._tag === "Tag" && !INLINE.has(node.name)) {
        const written = block(node)
        const indent = /(?:^|\n)([ \t]*)$/.exec(out)?.[1] ?? ""
        const before = out.trimEnd()
        // A block right after a list's mark (`- <page …>`) stays on its line.
        const inItem = /(?:^|\n)[ \t]*(?:[-*+]|\d+[.)])[ \t]+(?:\[[ xX]\][ \t]+)?$/.test(out)
        if (inItem) out += written
        else out = `${before}${before === "" ? "" : "\n\n"}${prefixed(written, indent, indent)}`
        ended = true
        continue
      }
      const written =
        node._tag === "Text" || node._tag === "Code"
          ? node.text
          : node._tag === "Image"
            ? link(words.image, url)
            : inline(node)
      if (ended && written.trim() !== "") {
        out = `${out}\n\n${written.replace(/^(?:[ \t]*\n)+/, "")}`
        ended = false
        continue
      }
      if (ended) continue
      out += written
    }
    return out
  }

  const text = render(parse(markdown)).trim()
  return { markdown: text, notShown }
}

/** The blocks whose caption says what is missing. */
const MEDIA: ReadonlySet<string> = new Set([
  "pdf",
  "file",
  "audio",
  "video",
  "external_object_instance",
])
