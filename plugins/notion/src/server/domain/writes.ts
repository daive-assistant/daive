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

/** The request of a write; `null` when it is not one Daive sends (an id that is not one, a forbidden field). */
export const requestOf = (_write: NotionWrite): WriteRequest | null => null
