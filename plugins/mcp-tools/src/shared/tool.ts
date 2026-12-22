import { Schema } from "effect"

/** The version of a tool's file this plugin writes, and the only one it reads. */
export const TOOL_VERSION = 1

/** A tool's name, the name of its file: lower case, digits and `_`, a letter first, 40 at most. */
export const TOOL_NAME = /^[a-z][a-z0-9_]{0,39}$/

export const TOOL_LIMITS = {
  labelChars: 80,
  descriptionChars: 4_000,
  parameterChars: 1_000,
  groupChars: 40,
  defaultTimeoutSeconds: 300,
  maxTimeoutSeconds: 3_600,
} as const

/**
 * A script promoted to an MCP Tool, kept in the project, in git: `<project>/mcp-tools/<name>.json`.
 * The code stays in Scripts: this is what Claude reads of it, and what Daive does around a call.
 * Its parameters are the script's inputs: their types come from the script, never from here.
 */
export const ToolDocument = Schema.Struct({
  version: Schema.Literal(TOOL_VERSION),
  /** The script it runs, by name (`script:<script>`). */
  script: Schema.String,
  /** What I read of it: the line of its calls in a conversation, the lists. */
  label: Schema.String,
  /** What the model reads to decide when to call it, in English. */
  description: Schema.String,
  /** What the model reads of each parameter, by name; without one, the script's own words. */
  parameters: Schema.optionalKey(Schema.Record(Schema.String, Schema.String)),
  /** It acts outside: every call asks me. Absent: it does. */
  writes: Schema.optionalKey(Schema.Boolean),
  /** What it gives back was written outside my team. Absent: it was not. */
  outside: Schema.optionalKey(Schema.Boolean),
  /** Every call asks me, whatever it does. Absent: it does not. */
  confirm: Schema.optionalKey(Schema.Boolean),
  /** Every session has it. Absent: only those of the actions that name it. */
  everywhere: Schema.optionalKey(Schema.Boolean),
  /** Seconds a call may take, what it waits for me left out. Absent: 300. */
  timeout: Schema.optionalKey(Schema.Number),
  /** The group it is listed under. */
  group: Schema.optionalKey(Schema.String),
})
export type ToolDocument = typeof ToolDocument.Type

/** What Claude Code calls the tool `name`: Daive's server, the plugin's prefix, its name. */
export const modelNameOf = (name: string): string => `mcp__daive__mcp_tools_${name}`

/** The id an action names the tool `name` by, as the catalog lists it. */
export const toolIdOf = (name: string): string => `mcp-tools.${name}`

/** What a document declares, its defaults applied. */
export const declaredOf = (document: ToolDocument) => ({
  writes: document.writes !== false,
  outside: document.outside === true,
  confirm: document.confirm === true,
  everywhere: document.everywhere === true,
  timeout: document.timeout ?? TOOL_LIMITS.defaultTimeoutSeconds,
})

/** A tool's name from a script's (`ask-for-review` gives `ask_for_review`), free among `taken`. */
export const toolNameFor = (script: string, taken: ReadonlySet<string>): string => {
  const base =
    script
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^[^a-z]+/, "")
      .slice(0, 36)
      .replace(/_+$/, "") || "tool"
  if (!taken.has(base)) return base
  for (let n = 2; ; n++) {
    const next = `${base}_${n}`
    if (!taken.has(next)) return next
  }
}
