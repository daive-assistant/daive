import { type PermissionRequest, requestKindOf } from "../contracts/index.ts"

/** The tools that only read: what they read is all a yes allows. */
const READS: ReadonlySet<string> = new Set(["Read", "Glob", "Grep", "WebFetch", "WebSearch"])
/** The shells: the command is all a yes allows. */
const SHELLS: ReadonlySet<string> = new Set(["Bash", "PowerShell"])

/** The longest subject a compact card shows whole, in characters, and on how many lines. */
const SIMPLE_CHARACTERS = 160
const SIMPLE_LINES = 3

/** `input[key]` when it is a string; `null` otherwise. */
const stringField = (input: unknown, key: string): string | null => {
  if (typeof input !== "object" || input === null) return null
  const value = (input as Readonly<Record<string, unknown>>)[key]
  return typeof value === "string" ? value : null
}

/** The first of `keys` whose value in `input` is a string. */
const firstString = (input: unknown, keys: ReadonlyArray<string>): string | null => {
  for (const key of keys) {
    const value = stringField(input, key)
    if (value !== null) return value
  }
  return null
}

/**
 * What a yes to `request` allows, as a compact card shows it: a shell's command, what a reading
 * tool reads; `null` for any other request (a question, a plan, a write, an edit, a tool of an MCP
 * server, a tool Daive does not know).
 */
export const askSubjectOf = (
  request: Pick<PermissionRequest, "tool" | "input" | "preview" | "secret">,
): string | null => {
  // A question, a plan, a confirm or a secret: never answered from one line.
  if (requestKindOf(request) !== "permission") return null
  return SHELLS.has(request.tool)
    ? stringField(request.input, "command")
    : READS.has(request.tool)
      ? firstString(request.input, ["file_path", "pattern", "path", "url", "query"])
      : null // Edit, Write, MultiEdit, NotebookEdit, mcp__…, any other
}

/** Whether a compact card shows all a yes allows: then it may be allowed from a tile. Unknown is `read`. */
export const askOf = (
  request: Pick<PermissionRequest, "tool" | "input" | "preview" | "secret">,
): "simple" | "read" => {
  const subject = askSubjectOf(request)
  return subject !== null &&
    subject.length <= SIMPLE_CHARACTERS &&
    subject.split("\n").length <= SIMPLE_LINES
    ? "simple"
    : "read"
}
