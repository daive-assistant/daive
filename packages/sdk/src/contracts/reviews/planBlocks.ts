import { type BlockAnchor, type NotePlacement, QUOTED_LINE_LIMIT } from "./Annotation.ts"

/**
 * A plan Claude proposes (`ExitPlanMode`) as its card shows it and as my notes on it are placed:
 * its body cut into blocks (paragraphs, list items, code fences, headings), and where a note's block
 * is in a plan now, found by its text. Pure: the server places a note with them, the web draws them.
 */

/** The longest plan a review sends, in characters: a `Deny.reason` of unknown bounds. */
export const PLAN_REVIEW_LENGTH_LIMIT = 20_000

/** The plan of an `ExitPlanMode` call. */
export const planTextOf = (input: unknown): string => {
  const plan =
    typeof input === "object" && input !== null
      ? (input as { readonly plan?: unknown }).plan
      : undefined
  return typeof plan === "string" ? plan : ""
}

/**
 * A plan as its card shows it: its first heading lifted to the card's header ("Plan" alone,
 * which the card already says, dropped), the rest as the body; a plan without one, whole.
 */
export const planPartsOf = (plan: string): { readonly title: string; readonly body: string } => {
  const lines = plan.split("\n")
  const at = lines.findIndex((line) => line.trim() !== "")
  const heading = at === -1 ? null : /^#{1,6}\s+(.+?)\s*#*\s*$/.exec(lines[at] ?? "")
  if (heading === null) return { title: "", body: plan }
  const title = (heading[1] ?? "").trim()
  return {
    title: /^plan\s*:?$/i.test(title) ? "" : title.replace(/^plan\s*:\s*/i, ""),
    body: lines
      .slice(at + 1)
      .join("\n")
      .replace(/^\s*\n/, ""),
  }
}

const FENCE = /^ {0,3}(`{3,}|~{3,})/
const ITEM = /^ {0,1}(?:[-*+]|\d{1,9}[.)])\s+/
const HEADING = /^ {0,3}#{1,6}(?:\s|$)/

/**
 * The blocks of a plan's body, in order, each its own text: a heading, a list item (with the lines
 * and the items indented under it), a code fence (to its closing fence, or the end), a paragraph.
 * Blank lines part them and belong to none. Pure.
 */
export const planBlocksOf = (body: string): ReadonlyArray<string> => {
  const lines = body.split("\n").map((line) => (line.endsWith("\r") ? line.slice(0, -1) : line))
  const blocks: Array<string> = []
  let current: Array<string> = []
  let kind: "item" | "paragraph" | null = null
  const close = () => {
    if (current.length > 0) blocks.push(current.join("\n").replace(/\s+$/, ""))
    current = []
    kind = null
  }
  for (let at = 0; at < lines.length; at++) {
    const line = lines[at] ?? ""
    const fence = FENCE.exec(line)
    if (fence !== null) {
      close()
      const mark = fence[1] ?? "```"
      const closing = new RegExp(`^ {0,3}${mark[0] === "~" ? "~" : "`"}{${mark.length},}\\s*$`)
      const fenced = [line]
      let end = at + 1
      for (; end < lines.length; end++) {
        const inner = lines[end] ?? ""
        fenced.push(inner)
        if (closing.test(inner)) break
      }
      blocks.push(fenced.join("\n").replace(/\s+$/, ""))
      at = Math.min(end, lines.length)
      continue
    }
    if (line.trim() === "") {
      // A blank line inside an item goes on with it when the next line is indented under it.
      const next = lines[at + 1] ?? ""
      if (kind === "item" && /^\s{2,}\S/.test(next) && !ITEM.test(next)) {
        current.push(line)
        continue
      }
      close()
      continue
    }
    if (HEADING.test(line)) {
      close()
      blocks.push(line.trim())
      continue
    }
    if (ITEM.test(line)) {
      close()
      current.push(line)
      kind = "item"
      continue
    }
    if (kind === null) kind = "paragraph"
    current.push(line)
  }
  close()
  return blocks
}

/**
 * A block as two are compared: each line without its trailing spaces, the whole trimmed, and the
 * number of a list item dropped (a step inserted above renumbers the ones below, not their text).
 */
const compared = (block: string): string =>
  block
    .split("\n")
    .map((line) => line.trimEnd())
    .join("\n")
    .trim()
    .replace(/^\d{1,9}[.)]\s+/, "")

/** A block without any space: a reflowed or reindented block is the same block. */
const loose = (block: string): string => block.replace(/\s+/g, "")

/** A neighbour as an anchor keeps it: its text cut to 400 characters. */
export const neighbourOf = (block: string | undefined): string | null =>
  block === undefined ? null : block.slice(0, QUOTED_LINE_LIMIT)

/** A block that proves nothing alone: three characters or fewer. */
const isTrivial = (block: string): boolean => compared(block).length <= 3

/** The anchor of the block at `index` of `blocks`, for a note on the plan of `request`. Pure. */
export const blockAnchorFields = (
  request: string,
  blocks: ReadonlyArray<string>,
  index: number,
): Pick<BlockAnchor, "request" | "quote" | "before" | "after"> => ({
  request,
  quote: (blocks[index] ?? "").slice(0, 4000),
  before: neighbourOf(blocks[index - 1]),
  after: neighbourOf(blocks[index + 1]),
})

/** The lines of a block as a `Changed` placement holds them, each cut to 400 characters. */
const linesOf = (block: string): ReadonlyArray<string> =>
  block.split("\n").map((line) => line.slice(0, QUOTED_LINE_LIMIT))

/**
 * Where the block of `anchor` is in `blocks` (a plan's, `planBlocksOf`), its number 1-based. In
 * order: its text is found (the one whose neighbours are the anchor's first): `Here`; found ignoring
 * every space: `Here`; a neighbour is found: `Changed`, with the block that stands beside it;
 * otherwise `Gone`. `near` says whether its neighbours are no longer the anchor's. A block or a
 * neighbour of three characters or fewer proves nothing alone. Pure.
 */
export const followBlock = (
  anchor: Pick<BlockAnchor, "quote" | "before" | "after">,
  blocks: ReadonlyArray<string>,
): NotePlacement => {
  const all = blocks.map(compared)
  const quote = compared(anchor.quote)
  // A neighbour is kept cut to 400 characters: two are compared on a shorter start of each.
  const key = (text: string) => compared(text).slice(0, QUOTED_LINE_LIMIT - 20)
  const before = anchor.before === null ? null : key(anchor.before)
  const after = anchor.after === null ? null : key(anchor.after)
  const neighbour = (at: number) => key(blocks[at] ?? "")
  const beforeHolds = (at: number) =>
    before === null ? at === 0 : at > 0 && neighbour(at - 1) === before
  const afterHolds = (at: number) =>
    after === null ? at === all.length - 1 : at < all.length - 1 && neighbour(at + 1) === after
  const score = (at: number) => (beforeHolds(at) ? 1 : 0) + (afterHolds(at) ? 1 : 0)

  for (const same of [
    (block: string) => block === quote,
    (block: string) => loose(block) === loose(quote),
  ]) {
    const found = all.flatMap((block, at) => (same(block) ? [at] : []))
    const trusted = isTrivial(quote) ? found.filter((at) => score(at) > 0) : found
    const best = trusted.reduce<number | undefined>(
      (pick, at) => (pick === undefined || score(at) > score(pick) ? at : pick),
      undefined,
    )
    if (best !== undefined) {
      return { _tag: "Here", start: best + 1, end: best + 1, near: score(best) < 2 }
    }
  }

  const changed = (at: number): NotePlacement => {
    const block = blocks[at]
    return block === undefined
      ? { _tag: "Gone" }
      : { _tag: "Changed", start: at + 1, end: at + 1, now: linesOf(block) }
  }
  const usable = (text: string | null): text is string => text !== null && !isTrivial(text)
  // Its neighbours now touch each other: the block is gone.
  const gone = (at: number, other: string | null) => other !== null && neighbour(at) === other
  if (usable(before)) {
    const at = all.findIndex((_, index) => index > 0 && neighbour(index - 1) === before)
    if (at !== -1) return gone(at, after) ? { _tag: "Gone" } : changed(at)
  }
  if (usable(after)) {
    const at = all.findIndex((_, index) => index < all.length - 1 && neighbour(index + 1) === after)
    if (at !== -1) return gone(at, before) ? { _tag: "Gone" } : changed(at)
  }
  return { _tag: "Gone" }
}
