import { defineStore } from "@daive/sdk/plugin"
import { NotionMessages as M } from "../messages.ts"

/**
 * What the plugin keeps of Notion, in the core's store: the rows of the databases I follow, and
 * the pages I follow alone or opened, with their text. The fields declared here are only those the
 * store reads; what a row holds whole is `server/domain/rows.ts`.
 *
 * - `page`: a page (`PageRow`), by its id, its properties by id: those every followed thing on its
 *   source uses or shows (`propertiesOf`), so that two instances that hold one row write the same.
 *   What a followed thing makes of it (its key, its group, its person) is read from there, never
 *   kept.
 * - `text`: the Markdown of a page and its open comments (`TextRow`), by the page's id.
 * - `database`: a source, its title and its properties (`DatabaseInfo`), by the source's id.
 * - `pass`: where the reads of a followed database stand (`PassRow`), by `Follow.id`: what a
 *   restart goes on from, without reading everything again.
 *
 * Its data source `followed`, one instance per followed database, by `Follow.id`. Its data source
 * `opened`, one instance per page followed alone, opened, watched for a change under a session, or
 * kept by a space, by the page's id: `OPENED_AT_MOST` at most.
 */
export const NOTION_STORE = defineStore({
  version: 1,
  kinds: {
    page: {
      id: "string",
      fields: { source: "string", editedAt: "string" },
      indexes: ["source"],
    },
    text: { id: "string", fields: {} },
    database: { id: "string", fields: {} },
    pass: { id: "string", fields: {} },
  },
  sources: {
    followed: {
      label: M.text("source.followed"),
      kinds: ["page", "database", "pass"],
    },
    opened: {
      label: M.text("source.opened"),
      kinds: ["page", "text", "database"],
    },
  },
})

/** The names of the data sources, as `Store.source` takes them. */
export const FOLLOWED = "followed"
export const OPENED = "opened"

/**
 * The parameters of `followed`. Changing one starts the instance over, telling nobody: another
 * view, another property to show, another account.
 */
export interface FollowedParams {
  /** Whose copy it is (`FollowsFile.account`); `null` before Notion said it once. */
  readonly account: string | null
  /** The source its rows are asked of. */
  readonly source: string
  /** The view whose filter it keeps, read again with the whole list. */
  readonly view: string | null
  /** Whether I took a part only of that filter (`FollowedDatabase.partly`). */
  readonly partly: boolean
  /** The ids of the properties to read, sorted (`propertiesOf`). */
  readonly properties: ReadonlyArray<string>
}

/** The parameters of `opened`: the page it keeps read, for that account. */
export interface OpenedParams {
  readonly account: string | null
  readonly page: string
}
