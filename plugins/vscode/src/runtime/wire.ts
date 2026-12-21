/**
 * What the extension and Daive say to each other, as plain types: the runtime imports Node alone,
 * so it says again the shapes of `src/shared/companion.ts`. A test decodes each of these with the
 * schemas, and the other way round. One line of JSON a message, 1 MiB at most.
 */

/** The protocol this extension speaks. */
export const PROTOCOL = 1

/** The most a line may weigh, in bytes: a longer one closes the connection. */
export const LINE_MAX = 1024 * 1024

/** Where to look once a folder is open (`OpenAt`). */
export interface WireOpenAt {
  readonly file: string
  readonly line: number | null
  readonly column: number | null
  readonly endLine: number | null
  readonly find: { readonly text: string; readonly offset: number } | null
  readonly diffWith: string | null
  readonly toolUse: string | null
}

/** One edit Claude made (`SessionEdit`). */
export interface WireEdit {
  readonly session: string
  readonly toolUse: string
  readonly part: number
  readonly seq: number
  readonly turn: number
  readonly at: number
  readonly file: string
  readonly tool: "Edit" | "MultiEdit" | "Write"
  readonly before: string | null
  readonly after: string
  readonly everywhere: boolean
  readonly created: boolean
  readonly why: { readonly text: string; readonly said: "claude" | "me" }
}

/** What the extension says (`FromEditor`). */
export type FromEditor =
  | {
      readonly _tag: "Hello"
      readonly v: 1
      readonly companion: string
      readonly window: string
      readonly beside: boolean
      readonly folders: ReadonlyArray<string>
      readonly app: string
    }
  | {
      readonly _tag: "At"
      readonly file: string | null
      readonly unsaved: number
      readonly busy: boolean
    }
  | {
      readonly _tag: "Mention"
      readonly file: string
      readonly from: number
      readonly to: number
      readonly turn: number | null
    }
  | { readonly _tag: "Back" }
  | { readonly _tag: "Show"; readonly session: string; readonly seq: number }
  | { readonly _tag: "Opened"; readonly n: number; readonly ok: boolean; readonly gone: boolean }
  | {
      readonly _tag: "Problems"
      readonly file: string
      readonly items: ReadonlyArray<{
        readonly line: number
        readonly message: string
        readonly source: string | null
      }>
    }

/** What Daive says (`ToEditor`). */
export type ToEditor =
  | { readonly _tag: "Welcome"; readonly v: 1; readonly project: string }
  | { readonly _tag: "Bye"; readonly reason: "folder" | "version" }
  | { readonly _tag: "Open"; readonly n: number; readonly at: WireOpenAt; readonly focus: boolean }
  | {
      readonly _tag: "Trail"
      readonly session: string
      readonly title: string
      readonly reset: boolean
      readonly edits: ReadonlyArray<WireEdit>
    }
  | {
      readonly _tag: "Say"
      readonly key: string
      readonly params: Readonly<Record<string, string>>
    }

/** The kinds of message Daive sends: any other is ignored. */
const TO_EDITOR_TAGS: ReadonlySet<string> = new Set(["Welcome", "Bye", "Open", "Trail", "Say"])

/** A message as the line that carries it. */
export const lineOf = (message: FromEditor): string => `${JSON.stringify(message)}\n`

/**
 * A line Daive sent, as a message; `null` for what is not JSON or a kind this extension does not
 * know, which it ignores.
 */
export const toEditorOf = (line: string): ToEditor | null => {
  try {
    const value: unknown = JSON.parse(line)
    if (typeof value !== "object" || value === null || Array.isArray(value)) return null
    const tag = (value as { readonly _tag?: unknown })._tag
    return typeof tag === "string" && TO_EDITOR_TAGS.has(tag) ? (value as ToEditor) : null
  } catch {
    return null
  }
}

/**
 * Cuts what a socket reads into lines. `push` gives the whole lines a chunk ends, or `null` once a
 * line passes `LINE_MAX`: the connection is then closed.
 */
export const lineReader = (max: number = LINE_MAX) => {
  let pending: Array<Buffer> = []
  let size = 0
  return {
    push: (chunk: Buffer): ReadonlyArray<string> | null => {
      const lines: Array<string> = []
      let start = 0
      for (let at = chunk.indexOf(10); at !== -1; at = chunk.indexOf(10, start)) {
        const piece = chunk.subarray(start, at)
        if (size + piece.length > max) return null
        lines.push(Buffer.concat([...pending, piece]).toString("utf8"))
        pending = []
        size = 0
        start = at + 1
      }
      const rest = chunk.subarray(start)
      if (size + rest.length > max) return null
      if (rest.length > 0) {
        pending.push(rest)
        size += rest.length
      }
      return lines.filter((line) => line.trim() !== "")
    },
  }
}
