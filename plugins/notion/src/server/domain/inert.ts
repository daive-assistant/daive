import { idOf, type Person, parseAddress } from "../../shared/index.ts"
import { replacedOnce } from "./drift.ts"

/**
 * Claude's text made inert before it leaves: it notifies nobody I did not name, creates no block,
 * and calls no address when it is shown. My own text never goes through here. Pure.
 *
 * Notion reads its own tags in Markdown. The tags that only give a form are known one by one, with
 * their attributes; whatever else starts like a tag has its `<` escaped, as Notion itself writes a
 * tag that is only text. This is no parser of Notion's Markdown: where it is not sure that a line is
 * code, it takes it for text, and code may then show a backslash that nobody wrote.
 */

export interface InertInput {
  readonly text: string
  /** The ids of the people I asked to notify: their mentions alone stay. Never a group nor an agent. */
  readonly notify: ReadonlyArray<string>
  /**
   * The people Notion knows here. A mention says whom it notifies by an id, and beside it any name
   * its writer likes: whose id it is comes from here alone, and one that is not here never stays.
   */
  readonly people: ReadonlyArray<Person>
  /** The text it replaces: a tag it already holds may stay, to the character, as many times. */
  readonly old?: string
  /** It is a comment, where Notion reads no block: a fence is not sure to hold code there. */
  readonly comment?: boolean
}

/** What leaves, and what was changed in it, for the card to say. */
export interface InertText {
  readonly text: string
  /** The people it does notify, once each. */
  readonly notifies: ReadonlyArray<Person>
  /** Whoever was made plain text, once each, by name (`tellApart`). */
  readonly plain: ReadonlyArray<string>
  /** How many tags were escaped, a tag and the one that closes it counted once. */
  readonly escaped: number
  /** How many images and media were made links. */
  readonly images: number
}

// ——— What stays ———

/** The tags that only give a form to a text, each with the attributes it may have. */
const FORMS: Readonly<Record<string, ReadonlyArray<string>>> = {
  b: [],
  i: [],
  s: [],
  u: [],
  code: [],
  br: [],
  // Never `discussion-urls`, which ties the text to a thread, but where it is already.
  span: ["color"],
  p: ["color"],
  h1: ["color"],
  h2: ["color"],
  h3: ["color"],
  h4: ["color"],
  quote: ["color"],
  callout: ["icon", "color"],
  toggle: ["heading", "color"],
  ul: [],
  ol: ["type", "start"],
  li: ["color"],
  todo: ["checked", "color"],
  equation: ["color"],
  "table-of-contents": ["color"],
  columns: [],
  column: ["ratio"],
  tabs: [],
  tab: ["icon"],
  table: ["fit-page-width", "header-row", "header-column"],
  colgroup: [],
  col: ["width", "color"],
  tr: ["color"],
  th: ["color"],
  td: ["color"],
  // A date without a reminder, which would notify at its time.
  date: ["start", "end", "start-time", "end-time", "time-zone"],
}

/** The tags that show, or read, what is at an address. */
const MEDIA: ReadonlyArray<string> = [
  "image",
  "img",
  "pdf",
  "file",
  "audio",
  "video",
  "embed",
  "bookmark",
]

/** The tags that hold nothing, closed or not. */
const ALONE: ReadonlyArray<string> = ["br", "col", "img"]

/** A value that is only that: no address, nothing written as something else. */
const isPlainValue = (name: string, value: string): boolean =>
  !/[&\\`\n]|\/\//.test(value) && (name !== "icon" || !/[/.]/.test(value))

/** The attributes of a tag; `null` when they are not all `name="value"`, each once. */
const attributesOf = (written: string): ReadonlyMap<string, string> | null => {
  const read = new Map<string, string>()
  const rest = written.replace(
    /\s+([a-z][a-z-]*)="([^"]*)"/gi,
    (_, name: string, value: string) => {
      if (read.has(name.toLowerCase())) return "!"
      read.set(name.toLowerCase(), value)
      return ""
    },
  )
  return rest.trim() === "" ? read : null
}

const isForm = (name: string, attributes: ReadonlyMap<string, string> | null): boolean => {
  if (attributes === null || !Object.hasOwn(FORMS, name)) return false
  return [...attributes].every(
    ([attribute, value]) => FORMS[name]?.includes(attribute) && isPlainValue(attribute, value),
  )
}

// ——— Where code is, for sure ———

/** Where the text is code for sure, and where it may be read otherwise than it looks. */
interface Reading {
  /** The end of the code that starts at `at`; `null` when none does. */
  readonly codeFrom: (at: number) => number | null
  readonly unsure: (at: number) => boolean
}

const FENCE = /^(`{3,})[\w+#.-]*[ \t]*$/
/** What may hold more lines, in which nothing is read as it is elsewhere. */
const LASTS =
  /```|~~~|\$\$|<[!?]|<\/?(?:equation|pre|script|style|textarea)\b|<code\b(?!.*<\/code>)/i
const SIMPLE_TAG = /<\/?(?:b|i|s|u|p|li|th|td|tr)>|<br ?\/?>/g
const TAG_START = /<[A-Za-z/!?]/

/** Whether `line` leaves a tag open, or may. */
const opensTag = (line: string): boolean =>
  TAG_START.test(line.replace(/\\./g, "").replace(/<[A-Za-z/][^<>]*>/g, ""))

/** The code between single backticks of `line`, two by two; what is around it, without its escapes. */
interface Code {
  readonly spans: ReadonlyArray<readonly [start: number, end: number]>
  readonly around: string
}

/** The code of `line`; `null` when it may be read otherwise. */
const codeIn = (line: string): Code | null => {
  if (/``|\$|\\`/.test(line)) return null
  const spans = [...line.matchAll(/`[^`]*`/g)].map(
    (match) => [match.index, match.index + match[0].length] as const,
  )
  const around = line.replace(/`[^`]*`/g, " ").replace(/\\./g, "")
  if (around.includes("`") || TAG_START.test(around.replace(SIMPLE_TAG, ""))) return null
  // A `|` in code still parts the cells of a table, and the code with them.
  if (spans.some(([start, end]) => line.slice(start, end).includes("|"))) return null
  return { spans, around }
}

/** How `text` is read. `blocks`: a fence at the margin, after a blank line, holds code once closed. */
const readingOf = (text: string, blocks: boolean): Reading => {
  const lines = text.split("\n")
  const code = new Map<number, number>()
  const doubts: Array<readonly [start: number, end: number]> = []
  let unsureFrom = Number.POSITIVE_INFINITY
  let offset = 0
  let afterBlank = true
  let plainParagraph = true
  for (let at = 0; at < lines.length; at++) {
    const line = lines[at] ?? ""
    const start = offset
    offset += line.length + 1
    if (line.trim() === "") {
      afterBlank = true
      plainParagraph = true
      continue
    }
    const marks: string | undefined = blocks && afterBlank ? FENCE.exec(line)?.[1] : undefined
    const closed =
      marks === undefined
        ? -1
        : lines.findIndex((other, next) => next > at && endsFence(other, marks))
    if (marks !== undefined && lines[closed]?.trimEnd() === marks) {
      for (at++; at <= closed; at++) offset += (lines[at] ?? "").length + 1
      at = closed
      code.set(start, offset - 1)
      continue
    }
    afterBlank = false
    const found = codeIn(line)
    plainParagraph &&= found !== null
    const read = plainParagraph && found !== null ? found.around : line
    if (LASTS.test(read) || opensTag(read)) {
      unsureFrom = start
      break
    }
    if (plainParagraph) {
      for (const [from, to] of found?.spans ?? []) code.set(start + from, start + to)
    } else if (/[`$]/.test(line)) doubts.push([start, offset])
  }
  return {
    codeFrom: (at) => code.get(at) ?? null,
    unsure: (at) => at >= unsureFrom || doubts.some(([start, end]) => at >= start && at < end),
  }
}

/** Whether `line` may close the fence `marks`, or be taken for its end. */
const endsFence = (line: string, marks: string): boolean => line.trimStart().startsWith(marks)

// ——— What acts in a text ———

/** What a token is told by: itself, and where it stands, as code is literal and text is not. */
interface Said {
  readonly raw: string
  /** All that says what it does, when `raw` is only the part that is escaped. */
  readonly whole: string
  readonly where: "text" | "code" | "unsure"
}

type Token =
  /** Nothing of it acts. */
  | { readonly _tag: "Text"; readonly raw: string }
  /** A person, a group, an agent, or a page, by the tag that names it or a link to it. */
  | (Said & {
      readonly _tag: "Mention"
      readonly address: string
      readonly label: string
      /** Written as Notion writes it: any other form is never let through. */
      readonly plain: boolean
      /** What closes it is still to come. */
      readonly opens: boolean
    })
  | (Said & {
      readonly _tag: "Tag"
      /** `""` for what only starts like a tag. */
      readonly name: string
      readonly closes: boolean
      readonly alone: boolean
      readonly attributes: ReadonlyMap<string, string> | null
    })
  /** `![…](…)`, whole when it is written plainly; its `!` alone otherwise. */
  | (Said & { readonly _tag: "Image"; readonly shown: boolean })
  /** What would make a link, or a citation, to someone or to an address that hides what it is. */
  | (Said & { readonly _tag: "Link" })

const MENTION =
  /^<(mention(?:-[a-z-]+)?)((?:\s+[a-z-]+="[^"<>]*")*)\s*(?:\/>|>([^<>]*)<\/\1\s*>|>)/i
const PEOPLE_LINK =
  /^\[([^[\]\\`<>!]*)\]\(\s*<?((?:user|group|agent):\/\/[^\s)<>]*)>?\s*(?:"[^"]*")?\s*\)/i
const TAG = /^<(\/?)([a-z][a-z0-9_-]*)((?:[^<>"]|"[^"<>]*")*?)(\/?)>/i
const AUTOLINK = /^<https?:\/\/[^\s<>"'`\\]+>/i
const IMAGE =
  /^!\[(?:\\.|[^[\]\\<])*\]\(\s*(?:<[^<>\n]*>|[^\s()<>]*)(?:\s+(?:"[^"]*"|'[^']*'))?\s*\)/

/** Whether a link to `address` may name someone, or hides where it goes. */
const hidesWhere = (address: string): boolean => {
  const start = /^[^/?#]*/.exec(address)?.[0] ?? ""
  return /[&\\]/.test(start) || /^(?:user|group|agent|collection|javascript|data):/i.test(start)
}

/** The link, the definition or the citation at `at` that hides where it goes: what to escape, and all of it. */
const hiddenLinkAt = (text: string, at: number): Pick<Said, "raw" | "whole"> | null => {
  const rest = text.slice(at, at + 4000)
  const hidden = (raw: string, found: RegExpExecArray) =>
    hidesWhere(found[1] ?? "") ? { raw, whole: found[0] } : null
  const link = /^\]\(\s*<?\s*([^\s)>]*)/.exec(rest)
  if (link !== null) return hidden("](", link)
  const cited = /^\[\^\s*([^\]]*)/.exec(rest)
  if (cited !== null) return hidden("[^", cited)
  const defined = /^\]:\s*<?\s*(\S*)/.exec(rest)
  const line = text.slice(text.lastIndexOf("\n", at) + 1, at)
  return defined !== null && /^[\s>]*\[/.test(line) ? hidden("]:", defined) : null
}

/** `text` cut in what may act and what does not, from its start to its end, nothing left out. */
const tokensOf = (text: string, blocks: boolean): ReadonlyArray<Token> => {
  const reading = readingOf(text, blocks)
  const tokens: Array<Token> = []
  let from = 0
  let at = 0
  // The end of the `<code>` it is in: what is there is literal, and is never the same as elsewhere.
  let codeEnds = -1
  const said = (raw: string, whole = raw): Said => ({
    raw,
    whole,
    where: at < codeEnds ? "code" : reading.unsure(at) ? "unsure" : "text",
  })
  const found = (token: Token) => {
    if (from < at) tokens.push({ _tag: "Text", raw: text.slice(from, at) })
    tokens.push(token)
    at += token.raw.length
    from = at
  }
  const tagAt = (): Token => {
    const rest = text.slice(at)
    const mention = MENTION.exec(rest)
    if (mention !== null) {
      const [raw, name = "", written = "", label] = mention
      const attributes = attributesOf(written)
      const address = attributes?.get("url") ?? ""
      const opens = label === undefined && !raw.endsWith("/>")
      return {
        _tag: "Mention",
        ...said(raw),
        address,
        label: label ?? "",
        opens,
        plain:
          name === "mention" &&
          !opens &&
          [...(attributes?.keys() ?? [])].every((one) => one === "url" || one === "type"),
      }
    }
    const tag = TAG.exec(rest)
    if (tag === null) {
      return { _tag: "Tag", ...said("<"), name: "", closes: false, alone: true, attributes: null }
    }
    const [raw, slash, written = "", attributes = "", end] = tag
    const name = written.toLowerCase()
    return {
      _tag: "Tag",
      ...said(raw),
      name,
      closes: slash === "/",
      alone: end === "/" || ALONE.includes(name),
      attributes: attributesOf(attributes),
    }
  }
  while (at < text.length) {
    const code = reading.codeFrom(at)
    if (code !== null) {
      at = code
      continue
    }
    const character = text[at]
    if (character === "\\") {
      at += 2
      continue
    }
    if (character === "<" && TAG_START.test(text.slice(at, at + 2))) {
      const link = AUTOLINK.exec(text.slice(at, at + 4000))
      if (link !== null) {
        at += link[0].length
        continue
      }
      const token = tagAt()
      found(token)
      if (token._tag === "Tag" && token.name === "code" && !token.closes && at > codeEnds) {
        const end = text.indexOf("</code>", at)
        if (end !== -1 && !/\n\s*\n/.test(text.slice(at, end))) codeEnds = end
      }
      continue
    }
    if (character === "!" && text[at + 1] === "[") {
      const image = IMAGE.exec(text.slice(at))?.[0]
      const asked = /^!\[[^\]]*\]\s*[[(][^\])]*/.exec(text.slice(at, at + 4000))?.[0]
      const token = image === undefined ? said("!", asked) : said(image)
      found({ _tag: "Image", ...token, shown: image !== undefined || asked !== undefined })
      continue
    }
    if (character === "[") {
      const named = PEOPLE_LINK.exec(text.slice(at, at + 4000))
      if (named !== null) {
        const [raw, label = "", address = ""] = named
        found({ _tag: "Mention", ...said(raw), address, label, plain: false, opens: false })
        continue
      }
    }
    if (character === "[" || character === "]") {
      const hidden = hiddenLinkAt(text, at)
      if (hidden !== null) {
        found({ _tag: "Link", ...said(hidden.raw, hidden.whole) })
        continue
      }
    }
    at++
  }
  if (from < text.length) tokens.push({ _tag: "Text", raw: text.slice(from) })
  return tokens
}

// ——— What leaves ———

/** `text` as Markdown shows it, and nothing more. */
const asText = (text: string): string =>
  text
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[\\`*_~$[\]<>|#&!]/g, "\\$&")

/** A name, or words that stood for something: never an address, which what is around could link to. */
const nameAsText = (name: string): string => asText(name.replace(/:?\/\//g, " "))

/** The address of a media, when a link may go there: `http` or `https`, nothing that ends the link. */
const linkTo = (address: string): string | null => {
  if (!/^https?:\/\/[^\s<>"\\]+$/i.test(address)) return null
  const safe = address.replace(/[()`$|[\]]/g, (one) => `%${one.charCodeAt(0).toString(16)}`)
  return `[${asText(safe)}](${safe})`
}

/** Whether two names are the same, but for their capitals. */
export const sameName = (one: string, other: string): boolean =>
  one.normalize("NFC").trim().toLowerCase() === other.normalize("NFC").trim().toLowerCase()

/** The name of `person`, with their id when another of `people` has the same. */
export const tellApart = (person: Person, people: ReadonlyArray<Person>): string =>
  people.some((one) => one.id !== person.id && sameName(one.name, person.name))
    ? `${person.name} (${person.id})`
    : person.name

/** The person an address names; `null` for a group, an agent, a page, or someone nobody knows. */
const personAt = (address: string, people: ReadonlyArray<Person>): Person | null => {
  const id = /^user:\/\/([A-Za-z0-9-]+)$/.exec(address)?.[1]
  if (id === undefined) return null
  return people.find((one) => (idOf(one.id) ?? one.id) === (idOf(id) ?? id)) ?? null
}

/** Whether an address names someone, a team or an agent. */
const namesSomeone = (address: string): boolean => /^\s*(?:user|group|agent):/i.test(address)

/** The tag `raw` as text: what its attributes hold is text too then, where a bracket could act. */
const tagAsText = (raw: string): string =>
  `\\${raw.replace(/(\\*)([[\]])/g, (whole, slashes: string, bracket: string) =>
    slashes.length % 2 === 1 ? whole : `${slashes}\\${bracket}`,
  )}`

const keyOf = ({ where, whole }: Said): string => `${where} ${whole}`

/** How many times each thing that acts is in `tokens`. */
const countsOf = (tokens: ReadonlyArray<Token>): Map<string, number> => {
  const counts = new Map<string, number>()
  for (const token of tokens) {
    if (token._tag === "Text") continue
    counts.set(keyOf(token), (counts.get(keyOf(token)) ?? 0) + 1)
  }
  return counts
}

const withLineFeeds = (text: string): string => text.replace(/\r\n?/g, "\n")

/** `text` as it may leave, and what was changed in it. */
export const inertOf = (input: InertInput): InertText => {
  const blocks = input.comment !== true
  const held = countsOf(tokensOf(withLineFeeds(input.old ?? ""), blocks))
  /** By id. */
  const notifies = new Map<string, Person>()
  const plain = new Set<string>()
  let escaped = 0
  let images = 0
  let sent = ""
  /** What became of each tag left open: what closes it follows. */
  const open: Array<{ readonly name: string; readonly as: "kept" | "escaped" | "dropped" }> = []

  /** Whether the text it replaces already had it, one more time than it was used so far. */
  const wasThere = (token: Said): boolean => {
    const key = keyOf(token)
    const left = held.get(key) ?? 0
    if (left > 0) held.set(key, left - 1)
    return left > 0
  }
  const put = (what: string) => {
    sent += what
  }
  /** Puts what was not written there: it never makes a tag, an image or a link of what is before it. */
  const putNew = (what: string) => {
    const before = /(?<!\\)(?:\\\\)*([<![\]]|\[\^\s*|\][(:]\s*)$/.exec(sent)?.[1]
    if (before !== undefined) {
      // `](` is escaped after its bracket, which may close one that stays.
      const [first, second] = /^\][(:]/.test(before) ? ["]", before.slice(1)] : ["", before]
      sent = `${sent.slice(0, -before.length)}${first}\\${second}`
    }
    sent += what
  }
  const putEscaped = (raw: string) => {
    escaped++
    put(tagAsText(raw))
  }

  const putMention = (token: Extract<Token, { _tag: "Mention" }>) => {
    if (wasThere(token)) return put(token.raw)
    const person = personAt(token.address, input.people)
    if (token.opens) open.push({ name: "mention", as: "dropped" })
    if (!namesSomeone(token.address)) {
      // A page, as its bare address would name it too. Of anything else, only its name is left.
      if (token.plain && parseAddress(token.address) !== null) return put(token.raw)
      escaped++
      return putNew(nameAsText(token.label) || " ")
    }
    if (person !== null && token.plain && input.notify.includes(person.id)) {
      notifies.set(person.id, person)
      return put(token.raw)
    }
    const name = (person?.name ?? token.label).replace(/\s+/g, " ").trim() || "someone"
    plain.add(person === null ? name : tellApart({ ...person, name }, input.people))
    putNew(nameAsText(name))
  }

  const putTag = (token: Extract<Token, { _tag: "Tag" }>) => {
    // What only starts like a tag may be read as anything: it never stays.
    if (token.name === "") return putEscaped(token.raw)
    if (token.closes) {
      const at = open.findLastIndex(({ name }) => name === token.name)
      const as = open[at]?.as
      if (at !== -1) open.splice(at, 1)
      if (as === "kept") return put(token.raw)
      if (as === "escaped") return put(tagAsText(token.raw))
      if (as === "dropped") return putNew(" ")
      return wasThere(token) ? put(token.raw) : putEscaped(token.raw)
    }
    const opened = (as: "kept" | "escaped" | "dropped") => {
      if (!token.alone) open.push({ name: token.name, as })
    }
    if (wasThere(token) || isForm(token.name, token.attributes)) {
      opened("kept")
      return put(token.raw)
    }
    const source = token.attributes?.get("source") ?? token.attributes?.get("src") ?? ""
    const link = MEDIA.includes(token.name) ? linkTo(source) : null
    if (link !== null) {
      images++
      opened("dropped")
      return putNew(token.alone ? link : `${link} `)
    }
    opened("escaped")
    putEscaped(token.raw)
  }

  const putImage = (token: Extract<Token, { _tag: "Image" }>) => {
    if (wasThere(token)) return put(token.raw)
    if (token.raw === "!") {
      if (token.shown) images++
      return put("\\!")
    }
    const [, alt = "", address = ""] =
      /^!\[((?:\\.|[^[\]\\<])*)\]\(\s*<?([^\s<>]*?)>?(?:\s[^)]*)?\)$/.exec(token.raw) ?? []
    const link = linkTo(address)
    if (link === null) {
      escaped++
      return putNew(nameAsText(alt) || " ")
    }
    images++
    // Its words leave as text: whatever a tag or a link in them would do is not done.
    const words = alt.replace(/\\([!-/:-@[-`{-~])/g, "$1")
    putNew(
      words.trim() === "" ? link : `[${asText(words)}]${link.slice(link.lastIndexOf("]") + 1)}`,
    )
  }

  for (const token of tokensOf(withLineFeeds(input.text), blocks)) {
    switch (token._tag) {
      case "Text":
        put(token.raw)
        break
      case "Mention":
        putMention(token)
        break
      case "Tag":
        putTag(token)
        break
      case "Image":
        putImage(token)
        break
      case "Link":
        if (wasThere(token)) put(token.raw)
        else {
          escaped++
          put(token.raw === "](" ? "]\\(" : `\\${token.raw}`)
        }
        break
    }
  }
  return { text: sent, notifies: [...notifies.values()], plain: [...plain], escaped, images }
}

/** Whether `token` tells someone, or reads an address, once it is no longer only text. */
const reaches = (token: Exclude<Token, { _tag: "Text" }>): boolean => {
  if (token._tag !== "Tag") return true
  return !token.closes && (MEDIA.includes(token.name) || token.name.startsWith("mention"))
}

/**
 * Whether putting `sent`, inert already, where `old` is in the text `page` wakes up something that
 * was only text there: a mention someone wrote as text, whose backslash or whose fence the
 * replacement takes away. Neither `old` nor `sent` alone can tell; such a replacement is not made.
 */
export const wakesUp = (page: string, old: string, sent: string): boolean => {
  const acting = (text: string): Map<string, number> => {
    const counts = new Map<string, number>()
    for (const token of tokensOf(withLineFeeds(text), true)) {
      if (token._tag === "Text" || !reaches(token)) continue
      counts.set(token.whole, (counts.get(token.whole) ?? 0) + 1)
    }
    return counts
  }
  const before = acting(page)
  const brought = acting(sent)
  // What `old` had already is not brought: it acts after only if it did before.
  for (const [whole, count] of acting(old)) brought.set(whole, (brought.get(whole) ?? 0) - count)
  return [...acting(replacedOnce(page, old, sent))].some(
    ([whole, count]) => count > (before.get(whole) ?? 0) + Math.max(0, brought.get(whole) ?? 0),
  )
}
