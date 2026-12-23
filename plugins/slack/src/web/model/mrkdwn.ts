/**
 * What a message says, read from Slack's `mrkdwn` (pure): a few kinds of parts, and never HTML. What
 * is not one of them stays as it was written.
 */
export type Part =
  | { readonly _tag: "Text"; readonly text: string }
  | { readonly _tag: "Bold"; readonly parts: ReadonlyArray<Part> }
  /** `block`: on lines of its own. */
  | { readonly _tag: "Code"; readonly text: string; readonly block: boolean }
  /**
   * `address`: where it goes, to be shown before its text, so that no text pushes it out of sight;
   * `null` when the text says it already. A text that says one address never hides another.
   */
  | {
      readonly _tag: "Link"
      readonly href: string
      readonly text: string
      readonly address: string | null
    }
  | { readonly _tag: "Person"; readonly id: string }
  /** `label`: its name as Slack wrote it, if it did. */
  | { readonly _tag: "Channel"; readonly id: string; readonly label: string | null }

/**
 * In this order: a block of code, code, what Slack puts between `<` and `>` (what someone typed
 * there is escaped), a bold text that touches no word.
 */
const PART =
  /```([\s\S]+?)```|`([^`\n]+)`|<([^<>\n]+)>|(?<![\p{L}\p{N}*])\*(?!\s)([^*\n]*[^*\s])\*(?![\p{L}\p{N}*])/gu

/** The three characters Slack escapes; `&` last, so that `&amp;lt;` reads `&lt;`. */
const unescaped = (text: string): string =>
  text.replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&amp;", "&")

/** `<x|label>`, cut; `null` without a label. */
const labelled = (inside: string): readonly [string, string | null] => {
  const at = inside.indexOf("|")
  const label = at === -1 ? "" : unescaped(inside.slice(at + 1)).trim()
  return [at === -1 ? inside : inside.slice(0, at), label === "" ? null : label]
}

/** An address as it is compared with a text that may leave its scheme and its last `/` out. */
const bare = (address: string): string =>
  address.replace(/^(https?:\/\/|mailto:)/i, "").replace(/\/$/, "")

/** The longest host, path and text drawn whole, beside each other. */
const HOST_MAX = 60
const PATH_MAX = 40
const TEXT_MAX = 120

const startOf = (text: string, max: number): string =>
  text.length > max ? `${text.slice(0, max)}…` : text

/** Where a link goes, in short: its host first, which keeps its end, what tells whose it is. */
const addressOf = ({ host, pathname, search, hash }: URL): string => {
  const [where, rest] = host === "" ? [pathname, search] : [host, `${pathname}${search}${hash}`]
  const whose = where.length > HOST_MAX ? `…${where.slice(-HOST_MAX)}` : where
  return `${whose}${startOf(rest.replace(/\/$/, ""), PATH_MAX)}`
}

/** A link to the web or to a mailbox; a text for any other address, which nothing opens. */
const linkOf = (raw: string, label: string | null): Part => {
  const written = unescaped(raw)
  const url = URL.canParse(written) ? new URL(written) : null
  if (url === null || !["http:", "https:", "mailto:"].includes(url.protocol)) {
    return { _tag: "Text", text: label === null ? written : `${label} (${written})` }
  }
  // As the browser reads it: its host in ASCII, nothing in it that turns the text around.
  const { href } = url
  const text = (label ?? href).replace(/\s+/g, " ")
  return bare(text) === bare(href)
    ? { _tag: "Link", href, text, address: null }
    : { _tag: "Link", href, text: startOf(text, TEXT_MAX), address: addressOf(url) }
}

/** What stands between `<` and `>`. */
const referenceOf = (inside: string): Part => {
  const [what, label] = labelled(inside)
  const id = what.slice(1)
  switch (what[0]) {
    case "@":
      return { _tag: "Person", id }
    case "#":
      return { _tag: "Channel", id, label }
    case "!": {
      // `<!here>`, `<!subteam^S0|@team>`, `<!date^…|Dec 23>`.
      const name = label ?? id.split("^")[0] ?? id
      const isDate = id.startsWith("date^")
      return { _tag: "Text", text: isDate || name.startsWith("@") ? name : `@${name}` }
    }
    default:
      return linkOf(what, label)
  }
}

/** Code as it was typed: Slack marks the addresses in it too, which open nothing there. */
const codeOf = (text: string): string =>
  unescaped(text.replace(/<([^<>\n]+)>/g, (_, inside: string) => labelled(inside)[1] ?? inside))

const read = (text: string, isBold: boolean): ReadonlyArray<Part> => {
  const parts: Array<Part> = []
  const say = (words: string) => {
    if (words !== "") parts.push({ _tag: "Text", text: unescaped(words) })
  }
  let done = 0
  for (const match of text.matchAll(PART)) {
    const [whole, block, code, inside, bold] = match
    if (bold !== undefined && isBold) continue
    say(text.slice(done, match.index))
    done = match.index + whole.length
    if (block !== undefined) {
      parts.push({ _tag: "Code", text: codeOf(block).replace(/^\n|\n$/g, ""), block: true })
    } else if (code !== undefined) {
      parts.push({ _tag: "Code", text: codeOf(code), block: false })
    } else if (inside !== undefined) {
      parts.push(referenceOf(inside))
    } else if (bold !== undefined) {
      parts.push({ _tag: "Bold", parts: read(bold, true) })
    }
  }
  say(text.slice(done))
  return parts
}

/** The parts of `text`, in order. */
export const partsOf = (text: string): ReadonlyArray<Part> => read(text, false)
