import { type GlimpseRow, plainLine, type Session } from "@daive/sdk/contracts"
import { lookOf, type VerbKey } from "./toolLooks.ts"

/** One line of a glimpse as it is drawn: Claude's words, a call as its page words it, or a question. */
export type GlimpseView =
  | { readonly key: string; readonly kind: "said"; readonly text: string }
  | { readonly key: string; readonly kind: "asked"; readonly text: string }
  | {
      readonly key: string
      readonly kind: "called"
      readonly verb: VerbKey
      readonly subject: string
    }

/** What a tool call acts on, with the tool's own name for those a verb does not name. */
const subjectOf = (tool: string, target: string): string => {
  // No input is read here: the server already named the target, so the look gives the verb and,
  // for a call its verb does not name (`mcp__…`, any other), the tool.
  const look = lookOf(tool, {}, null, "")
  return [look.kind === "mcp" || look.kind === "other" ? look.subject : "", target]
    .filter((part) => part !== "")
    .join(" ")
}

/** `row` as it is drawn, every text through `plainLine`. */
export const glimpseViewOf = (row: GlimpseRow): GlimpseView => {
  const key = String(row.seq)
  switch (row.line._tag) {
    case "Said":
      return { key, kind: "said", text: plainLine(row.line.text) }
    case "Asked":
      return { key, kind: "asked", text: plainLine(row.line.text) }
    case "Called":
      return {
        key,
        kind: "called",
        verb: lookOf(row.line.tool, {}, null, "").verb,
        subject: plainLine(subjectOf(row.line.tool, row.line.target)),
      }
  }
}

/**
 * What a glimpse shows for `session`: the last `rows` of `lines`, oldest first; with none yet,
 * the session's `lastWords` as one line of Claude's; nothing when it has neither (or `rows` is 0).
 */
export const glimpseOf = (
  session: Pick<Session, "lastWords">,
  lines: ReadonlyArray<GlimpseRow>,
  rows: number,
): ReadonlyArray<GlimpseView> => {
  const count = Math.max(0, Math.floor(rows))
  if (count === 0) return []
  if (lines.length > 0) return lines.slice(-count).map(glimpseViewOf)
  const words = session.lastWords === null ? "" : plainLine(session.lastWords)
  return words === "" ? [] : [{ key: "last-words", kind: "said", text: words }]
}
