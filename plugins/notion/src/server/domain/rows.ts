import type { BatchRow, Row } from "@daive/sdk/server"
import { Schema } from "effect"
import {
  addressOf,
  DatabaseInfo,
  type FollowedDatabase,
  type FollowUse,
  type NotionPage,
  PageComment,
  type PageText,
  PropertyValue,
} from "../../shared/index.ts"
import { propertyValueOf } from "./properties.ts"
import { plainOf, rawOf, rawsOf, stringOf } from "./raw.ts"

/**
 * The rows of the store, and what is read from them. Pure. A page is kept as Notion gave it, its
 * properties by id; what a followed thing makes of it (its key, its status, its person) is read
 * from there each time (`pageOf`), so that two followed views of one database never fight over a
 * row.
 */

/** A page as the store keeps it (kind `page`). */
export const PageRow = Schema.Struct({
  id: Schema.String,
  title: Schema.String,
  url: Schema.String,
  /** An emoji, never an image. */
  icon: Schema.NullOr(Schema.String),
  /** The source it is a row of; `null` for a page alone. */
  source: Schema.NullOr(Schema.String),
  editedAt: Schema.String,
  /** Nobody may edit it in Notion; the API still can. */
  locked: Schema.Boolean,
  /** By property id. */
  properties: Schema.Record(Schema.String, PropertyValue),
})
export type PageRow = typeof PageRow.Type

/** The text of a page as the store keeps it (kind `text`), by the page's id. */
export const TextRow = Schema.Struct({
  id: Schema.String,
  /** Exactly as Notion writes it. */
  markdown: Schema.String,
  truncated: Schema.Boolean,
  /** How many of its blocks Markdown cannot say. */
  notShown: Schema.Number,
  /** The open ones, oldest first. */
  comments: Schema.Array(PageComment),
})
export type TextRow = typeof TextRow.Type

const decodePage = Schema.decodeUnknownOption(PageRow)
const decodeText = Schema.decodeUnknownOption(TextRow)
const decodeDatabase = Schema.decodeUnknownOption(DatabaseInfo)

/** What the store holds, decoded; `null`: a row of another version, which the next read writes again. */
export const pageRowOf = (row: Row): PageRow | null => {
  const read = decodePage(row.data)
  return read._tag === "Some" ? read.value : null
}
export const textRowOf = (row: Row): PageText | null => {
  const read = decodeText(row.data)
  if (read._tag === "None") return null
  const { id: _id, ...text } = read.value
  return { ...text, readAt: row.fetchedAt }
}
export const databaseRowOf = (row: Row): DatabaseInfo | null => {
  const read = decodeDatabase(row.data)
  return read._tag === "Some" ? read.value : null
}

/** A value as a row of a batch. */
export const batchRowOf = (value: PageRow | TextRow | DatabaseInfo): BatchRow => ({
  id: value.id,
  data: value,
})

const NO_USE: FollowUse = { status: null, person: null, due: null, key: null }

/** A page as what I follow shows it: the four properties `use` names given their meaning. */
export const pageOf = (row: PageRow, use: FollowUse = NO_USE): NotionPage => {
  const value = (id: string | null) => (id === null ? undefined : row.properties[id])
  const key = value(use.key)
  const status = value(use.status)
  const person = value(use.person)
  const due = value(use.due)
  return {
    id: row.id,
    title: row.title,
    url: row.url,
    icon: row.icon,
    source: row.source,
    key: key?._tag === "Text" && key.text !== "" ? key.text : null,
    status: status?._tag === "Status" ? status.name : null,
    group: status?._tag === "Status" ? status.group : null,
    person: person?._tag === "People" ? person.people[0]?.name || null : null,
    due: due?._tag === "Date" ? due.start : null,
    properties: row.properties,
    editedAt: row.editedAt,
  }
}

/**
 * The ids of the properties to read of the source `source`, sorted: those every followed thing on
 * it uses or shows. The same for each of them, so that their reads write the same rows.
 */
export const propertiesOf = (
  source: string,
  follows: ReadonlyArray<FollowedDatabase>,
): ReadonlyArray<string> =>
  [
    ...new Set(
      follows
        .filter((one) => one.source === source)
        .flatMap(({ use, show }) => [use.status, use.person, use.due, use.key, ...show])
        .filter((id) => id !== null),
    ),
  ].toSorted()

/**
 * A page as Notion's API gives it, as the store keeps it; `null` when it is not one, or is in the
 * trash. `database`: its source, which says the group of a status; `only`: the properties to keep,
 * every one when left out.
 */
export const pageRowFrom = (
  raw: unknown,
  database: DatabaseInfo | null,
  only?: ReadonlyArray<string>,
): PageRow | null => {
  const page = rawOf(raw)
  const id = stringOf(page?.id)
  const editedAt = stringOf(page?.last_edited_time)
  if (page === null || page.object !== "page" || page.in_trash === true) return null
  if (id === null || editedAt === null) return null
  const icon = rawOf(page.icon)
  const given = rawsOf(Object.values(rawOf(page.properties) ?? {}))
  const properties: Record<string, PropertyValue> = {}
  for (const property of given) {
    const own = stringOf(property.id)
    if (own === null || (only !== undefined && !only.includes(own))) continue
    const info = database?.properties.find((one) => one.id === own) ?? null
    const value = propertyValueOf(property, info)
    if (value !== null) properties[own] = value
  }
  return {
    id,
    title: plainOf(given.find((property) => property.type === "title")?.title),
    url: stringOf(page.url) ?? addressOf(id),
    icon: icon?.type === "emoji" ? stringOf(icon.emoji) : null,
    source: stringOf(rawOf(page.parent)?.data_source_id),
    editedAt,
    locked: page.is_locked === true,
    properties,
  }
}
