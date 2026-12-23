import { idOf } from "../../shared/index.ts"

/**
 * What Daive may send to Notion: a closed list of routes, each with the only body it takes. Nothing
 * here deletes, moves, shares or locks a page, replaces a whole text, or changes the shape of a
 * database. Pure: `application/writer.ts` alone sends what `requestOf` gives.
 */

/** Every route a write may take. Adding one is a decision, checked by `test/writes.test.ts`. */
export const WRITE_ROUTES = {
  createPage: { method: "POST", path: "/v1/pages" },
  editText: { method: "PATCH", path: "/v1/pages/{id}/markdown" },
  setProperties: { method: "PATCH", path: "/v1/pages/{id}" },
  comment: { method: "POST", path: "/v1/comments" },
} as const
export type WriteRoute = keyof typeof WRITE_ROUTES

/** The fields that may never be in a body, at any depth. */
export const NEVER_SENT = [
  "in_trash",
  "erase_content",
  "allow_deleting_content",
  "replace_content",
  "is_locked",
] as const

/** Where a new page goes. */
export type Parent =
  | { readonly _tag: "Source"; readonly source: string }
  | { readonly _tag: "Page"; readonly page: string }

/** One write, its text already as it leaves. */
export type NotionWrite =
  /** `properties`: by id, as Notion takes them, the title apart. `quiet`: nobody is notified. */
  | {
      readonly _tag: "Create"
      readonly parent: Parent
      readonly title: string
      readonly properties: Readonly<Record<string, unknown>>
      readonly text: string
      readonly quiet: boolean
    }
  /** The one place where `old` is becomes `new`: Notion refuses it when it is gone, or there twice. */
  | {
      readonly _tag: "Replace"
      readonly page: string
      readonly old: string
      readonly new: string
    }
  /** At the end, or just after the heading `after`, as its line in the Markdown. */
  | {
      readonly _tag: "Insert"
      readonly page: string
      readonly text: string
      readonly after: string | null
    }
  | {
      readonly _tag: "Properties"
      readonly page: string
      readonly properties: Readonly<Record<string, unknown>>
      readonly quiet: boolean
    }
  /** On the page, or in answer to the thread `discussion`. */
  | {
      readonly _tag: "Comment"
      readonly page: string
      readonly text: string
      readonly discussion: string | null
    }

/** A write as the adapter sends it: its route, its path filled, its body. */
export interface WriteRequest {
  readonly route: WriteRoute
  readonly method: "POST" | "PATCH"
  readonly path: string
  readonly body: Readonly<Record<string, unknown>>
}

type Fields = Readonly<Record<string, unknown>>

/** The types of property a value may be written for: each value names its own, and nothing else. */
const WRITABLE: ReadonlyArray<string> = [
  "title",
  "rich_text",
  "number",
  "checkbox",
  "select",
  "multi_select",
  "status",
  "date",
  "people",
  "relation",
  "url",
  "email",
  "phone_number",
]

/** The id of the title of any page, whatever its database calls it. */
const TITLE = "title"

/** The most characters Notion takes in one piece of rich text. */
const PIECE_AT_MOST = 2000

const isFields = (value: unknown): value is Fields =>
  typeof value === "object" && value !== null && !Array.isArray(value)

/** Whether a field that may never leave is somewhere in `value`. A text that names one is no field. */
const holdsNeverSent = (value: unknown): boolean => {
  if (Array.isArray(value)) return value.some(holdsNeverSent)
  if (!isFields(value)) return false
  return Object.entries(value).some(
    ([name, held]) => NEVER_SENT.some((never) => never === name) || holdsNeverSent(held),
  )
}

/** Whether `value` sets one property and does nothing else: `{ [type]: … }`, its `type` said or not. */
const isPropertyValue = (value: unknown): boolean => {
  if (!isFields(value)) return false
  const names = Object.keys(value).filter((name) => name !== "type")
  const [type] = names
  return (
    names.length === 1 &&
    type !== undefined &&
    WRITABLE.includes(type) &&
    (value.type === undefined || value.type === type)
  )
}

const areProperties = (properties: Fields): boolean =>
  Object.values(properties).every(isPropertyValue)

/** `text` as Notion's rich text, in pieces it takes, none cut in the middle of a character. */
const richText = (text: string): ReadonlyArray<Fields> => {
  const pieces: Array<string> = [""]
  for (const character of text) {
    const last = pieces.length - 1
    const piece = pieces[last] ?? ""
    if (piece.length + character.length > PIECE_AT_MOST) pieces.push(character)
    else pieces[last] = piece + character
  }
  return pieces.filter((piece) => piece !== "").map((content) => ({ text: { content } }))
}

const quietly = (quiet: boolean): Fields => (quiet ? { notifications: { mode: "silent" } } : {})

/** The request of `route`, on the page `id` when its path names one; `null` with a forbidden field. */
const request = (route: WriteRoute, id: string | null, body: Fields): WriteRequest | null => {
  if (holdsNeverSent(body)) return null
  const { method, path } = WRITE_ROUTES[route]
  return { route, method, path: path.replace("{id}", id ?? ""), body }
}

const parentOf = (parent: Parent): Fields | null => {
  const id = idOf(parent._tag === "Source" ? parent.source : parent.page)
  if (id === null) return null
  return parent._tag === "Source"
    ? { type: "data_source_id", data_source_id: id }
    : { type: "page_id", page_id: id }
}

/**
 * The request of a write; `null` when it is not one Daive sends: an id that is not one, a property
 * whose value says anything but itself, a forbidden field, or nothing to write.
 */
export const requestOf = (write: NotionWrite): WriteRequest | null => {
  if (write._tag === "Create") {
    const parent = parentOf(write.parent)
    if (parent === null || !areProperties(write.properties)) return null
    if (Object.hasOwn(write.properties, TITLE)) return null
    return request("createPage", null, {
      parent,
      properties: { ...write.properties, [TITLE]: { title: richText(write.title) } },
      ...(write.text === "" ? {} : { markdown: write.text }),
      ...quietly(write.quiet),
    })
  }
  const page = idOf(write.page)
  if (page === null) return null
  switch (write._tag) {
    case "Replace":
      if (write.old === "") return null
      return request("editText", page, {
        type: "update_content",
        update_content: { content_updates: [{ old_str: write.old, new_str: write.new }] },
      })
    case "Insert":
      if (write.text === "" || write.after === "") return null
      return request("editText", page, {
        type: "insert_content",
        insert_content: {
          content: write.text,
          position:
            write.after === null ? { type: "end" } : { type: "after_content", anchor: write.after },
        },
      })
    case "Properties":
      if (Object.keys(write.properties).length === 0 || !areProperties(write.properties)) {
        return null
      }
      return request("setProperties", page, {
        properties: write.properties,
        ...quietly(write.quiet),
      })
    case "Comment": {
      if (write.text === "") return null
      if (write.discussion === null) {
        return request("comment", null, { parent: { page_id: page }, markdown: write.text })
      }
      const discussion = idOf(write.discussion)
      if (discussion === null) return null
      return request("comment", null, { discussion_id: discussion, markdown: write.text })
    }
  }
}
