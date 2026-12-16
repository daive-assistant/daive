import {
  LAST_TOOL_TARGET_LIMIT,
  LAST_WORDS_LIMIT,
  type LastTool,
  type SessionEvent,
} from "@daive/sdk/contracts"
import { Predicate } from "effect"

/** `text` on one line, cut to `limit` characters with an ellipsis. */
export const oneLine = (text: string, limit: number): string => {
  const collapsed = text.replace(/\s+/g, " ").trim()
  return collapsed.length <= limit ? collapsed : `${collapsed.slice(0, limit - 1).trimEnd()}…`
}

/** The keys a tool's input names what it acts on by, in order of preference. */
const TARGET_KEYS = [
  "file_path",
  "notebook_path",
  "command",
  "pattern",
  "url",
  "query",
  "path",
  "description",
  "skill",
] as const

/**
 * What a tool call acts on, as a row shows it after the tool's name: a path, the first line of a
 * command, a pattern; `null` when its input names none.
 */
export const toolTargetOf = (input: unknown): string | null => {
  if (!Predicate.isObject(input)) return null
  const record = input as Readonly<Record<string, unknown>>
  for (const key of TARGET_KEYS) {
    const value = record[key]
    if (typeof value === "string" && value.trim() !== "") {
      return oneLine(value.split("\n")[0] ?? "", LAST_TOOL_TARGET_LIMIT)
    }
  }
  return null
}

/** What a session shows of its last turn: Claude's last words and the last tool it called. */
export interface LastOfTurn {
  readonly lastWords: string | null
  readonly lastTool: LastTool | null
}

/**
 * Folds one event into the last words and tool of a session: a message of the person starts a
 * turn and forgets the last one's; a text of Claude is its last words; a tool call its last tool.
 */
export const foldLastOfTurn = (before: LastOfTurn, event: SessionEvent): LastOfTurn => {
  switch (event._tag) {
    case "UserMessage":
      return { lastWords: null, lastTool: null }
    case "AssistantText": {
      const words = oneLine(event.text, LAST_WORDS_LIMIT)
      return words === "" ? before : { ...before, lastWords: words }
    }
    case "ToolUse":
      return { ...before, lastTool: { tool: event.tool, target: toolTargetOf(event.input) } }
    default:
      return before
  }
}
