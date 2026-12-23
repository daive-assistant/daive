/** What agent-browser's replies say of a page. Pure. */

import { Option, Schema } from "effect"
import type { Dialog } from "../../shared/index.ts"
import type { Reply } from "../adapters/AgentBrowser.ts"

/** An element as the page's text names it, never by its place on the screen. */
export interface Element {
  readonly role: string
  readonly name: string
}

export interface Page {
  readonly url: string
  readonly title: string
  /** The page as text, or why it could not be read (a box that blocks it). */
  readonly text: string
  /** The elements that may be acted on, by reference (`e7`). */
  readonly refs: ReadonlyMap<string, Element>
  /** The box that blocks it: nothing else of the page is read while it is open. */
  readonly dialog: Dialog | null
}

const Url = Schema.Struct({ url: Schema.String })
const Title = Schema.Struct({ title: Schema.String })
const Snapshot = Schema.Struct({
  snapshot: Schema.String,
  refs: Schema.Record(Schema.String, Schema.Struct({ role: Schema.String, name: Schema.String })),
})

const read = <A, I>(schema: Schema.Codec<A, I>, reply: Reply | undefined): A | null =>
  reply?.success === true
    ? Option.getOrNull(Schema.decodeUnknownOption(schema)(reply.result))
    : null

/** The most a model reads of one page. */
export const TEXT_LIMIT = 30_000

export const cut = (text: string): string =>
  text.length <= TEXT_LIMIT ? text : `${text.slice(0, TEXT_LIMIT)}\n… (cut)`

/** The commands whose replies `pageOf` reads, in its order. */
export const readingOf = (brief = false): ReadonlyArray<ReadonlyArray<string>> => [
  ["get", "url"],
  ["get", "title"],
  brief ? ["snapshot", "-i"] : ["snapshot"],
]

/** The page the replies of `readingOf` tell, `null` when its address cannot be read. */
export const pageOf = (replies: ReadonlyArray<Reply>): Page | null => {
  const [url, title, snapshot] = replies
  const at = read(Url, url)
  if (at === null) return null
  const seen = read(Snapshot, snapshot)
  return {
    url: at.url,
    title: read(Title, title)?.title ?? "",
    text: cut(seen?.snapshot ?? snapshot?.error ?? ""),
    refs: new Map(Object.entries(seen?.refs ?? {})),
    dialog: null,
  }
}

const DialogStatus = Schema.Struct({
  hasDialog: Schema.Boolean,
  type: Schema.optionalKey(Schema.Literals(["alert", "confirm", "prompt", "beforeunload"])),
  message: Schema.optionalKey(Schema.String),
})

/** The box the reply of `dialog status` tells, `null` without one. */
export const dialogOf = (reply: Reply | undefined): Dialog | null => {
  const status = read(DialogStatus, reply)
  return status?.hasDialog === true
    ? { kind: status.type ?? "alert", text: status.message ?? "" }
    : null
}

/** A page a box blocks: what was last read of it, with the box in place of its text. */
export const blocked = (last: Page, dialog: Dialog): Page => ({
  ...last,
  dialog,
  text: `A ${dialog.kind} box blocks the page: “${dialog.text}”. Answer it with the dialog tool.`,
})

/** `@e7` and `e7` name the same element. */
export const refOf = (ref: string): string => ref.replace(/^@/, "")

export const sameElement = (a: Element, b: Element): boolean =>
  a.role === b.role && a.name === b.name

/** `button “Add to cart”`. */
export const elementWords = (element: Element): string =>
  element.name === "" ? `${element.role} without a name` : `${element.role} “${element.name}”`

/**
 * What a gesture changed, in lines of the page's text: those gone, those come. The whole text of a
 * page that is another one.
 */
export const changesOf = (before: Page, after: Page): string => {
  if (before.url !== after.url || after.dialog !== null) return after.text
  /** The lines of `from` that `other` does not hold, each as many times as it has too many. */
  const beyond = (from: string, other: string) => {
    const left = new Map<string, number>()
    for (const line of other.split("\n")) left.set(line, (left.get(line) ?? 0) + 1)
    return from.split("\n").filter((line) => {
      const count = left.get(line) ?? 0
      left.set(line, count - 1)
      return count <= 0
    })
  }
  const lines = [
    ...beyond(before.text, after.text).map((line) => `gone: ${line}`),
    ...beyond(after.text, before.text).map((line) => `new: ${line}`),
  ]
  return lines.length === 0 ? "Nothing changed on the page." : lines.join("\n")
}
