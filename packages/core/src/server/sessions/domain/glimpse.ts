import {
  GLIMPSE_LINE_LIMIT,
  GLIMPSE_LINES,
  GLIMPSE_TARGET_LIMIT,
  type GlimpseLine,
  type GlimpseRow,
  type PermissionRequest,
  type SessionEntry,
} from "@daive/sdk/contracts"
import { Predicate } from "effect"
import { oneLine, toolTargetOf } from "./lastWords.ts"

/** A text as it leaves: scrubbed of the known secrets, before it is cut. */
export type Scrub = (text: string) => string

const asIs: Scrub = (text) => text

/** `input` with each of its own strings scrubbed: what a target is read from. */
const scrubbedInput = (input: unknown, scrub: Scrub): unknown => {
  if (!Predicate.isObject(input) || Array.isArray(input)) return input
  return Object.fromEntries(
    Object.entries(input).map(([key, value]) => [
      key,
      typeof value === "string" ? scrub(value) : value,
    ]),
  )
}

/** What a tool call acts on, scrubbed and cut; empty when its input names nothing. */
const targetOf = (input: unknown, scrub: Scrub): string => {
  const target = toolTargetOf(scrubbedInput(input, scrub))
  return target === null ? "" : oneLine(target, GLIMPSE_TARGET_LIMIT)
}

/** The first question of an `AskUserQuestion` call, if it has one. */
const questionOf = (input: unknown): string | null => {
  if (!Predicate.isObject(input)) return null
  const questions = (input as { readonly questions?: unknown }).questions
  if (!Array.isArray(questions)) return null
  const [first] = questions as ReadonlyArray<unknown>
  if (!Predicate.isObject(first)) return null
  const question = (first as { readonly question?: unknown }).question
  return typeof question === "string" && question.trim() !== "" ? question : null
}

/** What a request asks, in a line: Claude Code's sentence, a question, else the tool and its target. */
const askedOf = (request: PermissionRequest, scrub: Scrub): string => {
  const said = request.title ?? questionOf(request.input)
  if (said !== null && said.trim() !== "") return oneLine(scrub(said), GLIMPSE_LINE_LIMIT)
  const target = targetOf(request.input, scrub)
  return oneLine(target === "" ? request.tool : `${request.tool} ${target}`, GLIMPSE_LINE_LIMIT)
}

/** The line an entry adds to a glimpse; `null` when it adds none. */
export const glimpseLineOf = (entry: SessionEntry, scrub: Scrub = asIs): GlimpseLine | null => {
  const event = entry.event
  switch (event._tag) {
    case "AssistantText": {
      const text = oneLine(scrub(event.text), GLIMPSE_LINE_LIMIT)
      return text === "" ? null : { _tag: "Said", text }
    }
    case "ToolUse":
      return {
        _tag: "Called",
        tool: oneLine(event.tool, GLIMPSE_LINE_LIMIT),
        target: targetOf(event.input, scrub),
      }
    case "PermissionAsked":
      return { _tag: "Asked", text: askedOf(event.request, scrub) }
    default:
      return null
  }
}

/**
 * Folds one entry of a session's conversation into its glimpse: Claude's words, its tool calls
 * and what it asks me each add a line, the oldest leaves past `GLIMPSE_LINES`; anything else, or
 * an entry already folded (its `seq` is not past the last line's), leaves `lines` as they were
 * (the same array). Pure; `scrub` takes the known secrets out of each text before it is cut.
 */
export const foldGlimpse = (
  lines: ReadonlyArray<GlimpseRow>,
  entry: SessionEntry,
  scrub: Scrub = asIs,
): ReadonlyArray<GlimpseRow> => {
  const last = lines.at(-1)
  if (last !== undefined && entry.seq <= last.seq) return lines
  const line = glimpseLineOf(entry, scrub)
  if (line === null) return lines
  return [...lines, { seq: entry.seq, at: entry.at, line }].slice(-GLIMPSE_LINES)
}
