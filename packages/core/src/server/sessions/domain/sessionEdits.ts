/**
 * The edits Claude made in a session, read from its conversation as it goes (`SessionEdits` of the
 * SDK): each `Edit`, each part of a `MultiEdit`, each `Write`, once its result says it went
 * without error. Of what was said, only the words that led to each: what Claude said last before
 * it in its turn, else the message that opened the turn. Pure: the core scrubs and cuts those
 * words (`whyTextOf`) before a plugin gets them.
 */
import {
  type Counted,
  countTurn,
  lettersOf,
  NO_TURN,
  SESSION_EDIT_LIMITS,
  type SessionEdit,
  type SessionEditTool,
  type SessionEntry,
  type TurnCount,
} from "@daive/sdk/contracts"

/** An edit as the conversation gives it, its words whole: `whyTextOf` cuts them once scrubbed. */
export type FoundEdit = Omit<SessionEdit, "why"> & {
  readonly why: { readonly text: string; readonly said: "claude" | "me" }
}

/** A call of an edit that waits for its result. */
interface PendingCall {
  readonly seq: number
  readonly at: number
  readonly turn: number
  readonly tool: SessionEditTool
  readonly input: unknown
  readonly why: FoundEdit["why"]
}

/** Where the reading of a session's edits is, entry after entry (`readEdits`). */
export interface EditsRead {
  readonly session: string
  /** The session's folder: a path Claude gave relative to it is resolved there. */
  readonly cwd: string
  readonly count: TurnCount
  /** The calls of edits still without their result, by id. */
  readonly pending: ReadonlyMap<string, PendingCall>
  /** What Claude said last in the turn under way; `null` while it said nothing in it. */
  readonly said: string | null
  /** The message that opened the turn under way; `null` before the first. */
  readonly asked: string | null
}

/** Nothing read yet of the session `session`, which works in `cwd`. */
export const startEdits = (session: string, cwd: string): EditsRead => ({
  session,
  cwd,
  count: NO_TURN,
  pending: new Map(),
  said: null,
  asked: null,
})

const isEditTool = (tool: string): tool is SessionEditTool =>
  tool === "Edit" || tool === "MultiEdit" || tool === "Write"

/** `file`, absolute: as it is when it is, else resolved in `cwd`. */
export const absoluteIn = (cwd: string, file: string): string => {
  if (file.startsWith("/")) return file
  const parts: Array<string> = []
  for (const part of `${cwd}/${file}`.split("/")) {
    if (part === "" || part === ".") continue
    if (part === "..") parts.pop()
    else parts.push(part)
  }
  return `/${parts.join("/")}`
}

/** `value[key]` when it is a string, else `null`. */
const stringAt = (value: unknown, key: string): string | null => {
  if (typeof value !== "object" || value === null) return null
  const found = (value as Readonly<Record<string, unknown>>)[key]
  return typeof found === "string" ? found : null
}

/** The changes of one part of an edit: what it replaced and what it wrote. */
interface Change {
  readonly before: string | null
  readonly after: string
  readonly everywhere: boolean
}

/** The change of an `Edit`'s input, or of one part of a `MultiEdit`; `null` when unread. */
const changeOf = (input: unknown): Change | null => {
  const before = stringAt(input, "old_string")
  const after = stringAt(input, "new_string")
  if (before === null || after === null) return null
  const everywhere =
    typeof input === "object" &&
    input !== null &&
    (input as Readonly<Record<string, unknown>>).replace_all === true
  return { before, after, everywhere }
}

/** The changes a call made, in order; none for an input it cannot read. */
const changesOf = (tool: SessionEditTool, input: unknown): ReadonlyArray<Change | null> => {
  switch (tool) {
    case "Edit":
      return [changeOf(input)]
    case "MultiEdit": {
      const edits =
        typeof input === "object" && input !== null
          ? (input as Readonly<Record<string, unknown>>).edits
          : undefined
      return Array.isArray(edits) ? edits.map(changeOf) : []
    }
    case "Write": {
      const content = stringAt(input, "content")
      return content === null ? [] : [{ before: null, after: content, everywhere: false }]
    }
  }
}

/** What a `Write`'s result says when it created the file. */
const CREATED = "File created successfully at:"

/** The edits of the call `id`, whose result `text` came without error. */
const editsOf = (
  read: EditsRead,
  id: string,
  call: PendingCall,
  result: string,
): ReadonlyArray<FoundEdit> => {
  const file = stringAt(call.input, "file_path")
  if (file === null || file === "") return []
  const created = call.tool === "Write" && result.trimStart().startsWith(CREATED)
  return changesOf(call.tool, call.input).flatMap((change, part) =>
    // A part it cannot read, or one too long to list, is left out; the others keep their place.
    change === null || change.after.length > SESSION_EDIT_LIMITS.after
      ? []
      : [
          {
            session: read.session,
            toolUse: id,
            part,
            seq: call.seq,
            turn: call.turn,
            at: call.at,
            file: absoluteIn(read.cwd, file),
            tool: call.tool,
            before: change.before,
            after: change.after,
            everywhere: change.everywhere,
            created,
            why: call.why,
          },
        ],
  )
}

/** The text of a message of mine, without the letters Daive put before it. */
const askedOf = (text: string) => (lettersOf(text)?.rest ?? text).trim()

/**
 * The reading after `entry`, and the edits it lists: a call of an edit waits for its result, and
 * is listed when that result came without error, at the place of its call (`seq`, `turn`). A
 * call asked again keeps its place; a second result lists nothing.
 */
export const readEdits = (
  read: EditsRead,
  entry: SessionEntry,
): readonly [EditsRead, ReadonlyArray<FoundEdit>] => {
  const counted: Counted = countTurn(read.count, entry)
  const next: EditsRead = { ...read, count: counted.count }
  const { event } = entry
  if (counted.opened && event._tag === "UserMessage") {
    return [{ ...next, said: null, asked: askedOf(event.text) }, []]
  }
  switch (event._tag) {
    case "AssistantText": {
      const said = event.text.trim()
      return [said === "" ? next : { ...next, said }, []]
    }
    case "ToolUse": {
      if (!isEditTool(event.tool)) return [next, []]
      const known = read.pending.get(event.id)
      // Asked again after a resume: the call stays where it was first, with what it asks now.
      if (known !== undefined) {
        const pending = new Map(read.pending)
        pending.set(event.id, { ...known, tool: event.tool, input: event.input })
        return [{ ...next, pending }, []]
      }
      if (!counted.shown) return [next, []]
      const pending = new Map(read.pending)
      pending.set(event.id, {
        seq: entry.seq,
        at: entry.at,
        turn: counted.count.turn,
        tool: event.tool,
        input: event.input,
        why:
          read.said !== null
            ? { text: read.said, said: "claude" }
            : { text: read.asked ?? "", said: "me" },
      })
      return [{ ...next, pending }, []]
    }
    case "ToolResult": {
      const call = read.pending.get(event.id)
      if (call === undefined) return [next, []]
      const pending = new Map(read.pending)
      pending.delete(event.id)
      return [{ ...next, pending }, event.isError ? [] : editsOf(read, event.id, call, event.text)]
    }
    default:
      return [next, []]
  }
}

/** The words of an edit as a plugin gets them, once scrubbed: `SESSION_EDIT_LIMITS.why` at most. */
export const whyTextOf = (scrubbed: string): string => {
  const text = scrubbed.trim()
  if (text.length <= SESSION_EDIT_LIMITS.why) return text
  let end = SESSION_EDIT_LIMITS.why - 1
  // Never half a character outside the basic plane.
  const last = text.charCodeAt(end - 1)
  if (last >= 0xd800 && last <= 0xdbff) end--
  return `${text.slice(0, end).trimEnd()}…`
}
