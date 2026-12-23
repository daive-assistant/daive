import { idOf, parseAddress } from "../shared/address.ts"
import { questionOf, UnknownQuestion } from "./question.ts"
import {
  type AskedOne,
  childTag,
  databaseOfSource,
  databaseUrlOf,
  type FakeComment,
  type FakeDatabase,
  type FakeNotion,
  type FakePage,
  type FakeProperty,
  type FakeSource,
  fakeId,
  isVisible,
  pageMention,
  sourceOf,
  TRANSCRIPT,
  urlOf,
} from "./state.ts"
import { FAKE_CONNECTION_TOKEN, FAKE_TOKEN, plainPage } from "./world.ts"

/**
 * The fake Notion's answers, as pure functions of its world and a request, in the shapes the real
 * one gave at the version `2026-12-01`: a page of a list has its title alone unless
 * `filter_properties` names others, one read by its id has them all, dates are to the minute, a comment does not move the date of its page, a locked page
 * takes writes, a bare address of a page becomes a mention of it, and a replacement whose text is
 * absent or there twice is refused. What it does not know it refuses, never ignores.
 */

export interface FakeRequest {
  readonly method: string
  /** Its path and query. */
  readonly url: string
  readonly authorization: string | null
  /** `Notion-Version`. */
  readonly version: string | null
  readonly body: unknown
  readonly now: number
}

/** A write the fake took, by its kind (`page.create`, `page.text`, `page.properties`, `comment.create`). */
export interface FakeWrote {
  readonly kind: string
  readonly page: string
}

export interface FakeAnswer {
  readonly status: number
  readonly body: unknown
  readonly headers: Readonly<Record<string, string>>
  readonly world: FakeNotion
  /** What it was asked, a write refused or not included. */
  readonly asked: AskedOne
  /** `null` for a read, and for a write it did not keep. */
  readonly wrote: FakeWrote | null
}

export const FAKE_VERSION = "2026-12-01"

type Json = Readonly<Record<string, unknown>>

const record = (value: unknown): Json =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Json) : {}

const isRecord = (value: unknown): value is Json =>
  typeof value === "object" && value !== null && !Array.isArray(value)

/** An error of Notion: thrown by what answers, given as its body. */
class Refusal extends Error {
  readonly status: number
  readonly code: string
  readonly more: Json
  constructor(status: number, code: string, message: string, more: Json = {}) {
    super(message)
    this.status = status
    this.code = code
    this.more = more
  }
}

const invalid = (message: string, more: Json = {}) =>
  new Refusal(400, "validation_error", message, more)
const missing = (what: string, id: string) =>
  new Refusal(
    404,
    "object_not_found",
    `Could not find ${what} with ID: ${id}. Make sure the relevant pages and databases are shared with your connection.`,
  )

/** The refusal of a text to replace: its message quotes the text, as Notion's does. */
const toolError = (message: string, template: string) =>
  invalid(message, {
    additional_data: {
      tool_error_code: "invalid_input",
      tool_error_class: "validation",
      tool_error_retryable: "false",
      tool_error_message_template: template,
    },
  })

// ——— What Notion gives ———

const toTheMinute = (at: number): string => new Date(Math.floor(at / 60_000) * 60_000).toISOString()

const PLAIN = {
  bold: false,
  italic: false,
  strikethrough: false,
  underline: false,
  code: false,
  color: "default",
}

const textItem = (content: string) => ({
  type: "text",
  text: { content, link: null },
  annotations: PLAIN,
  plain_text: content,
  href: null,
})

const rich = (text: string) => (text === "" ? [] : [textItem(text)])

const titleOf = (page: FakePage) => [
  ...rich(page.title),
  ...(page.titleDate === undefined
    ? []
    : [
        {
          type: "mention",
          mention: { type: "date", date: { start: page.titleDate, end: null, time_zone: null } },
          annotations: PLAIN,
          plain_text: page.titleDate,
          href: null,
        },
      ]),
]

const userRef = (id: string) => ({ object: "user", id })

const personNode = (world: FakeNotion, id: string) => {
  const user = world.users.find((one) => one.id === id)
  return user === undefined
    ? userRef(id)
    : {
        ...userRef(id),
        name: user.name,
        avatar_url: null,
        type: "person",
        person: { email: `${user.name.toLowerCase()}@example.com` },
      }
}

/** The name of a property as the fake gives an option of it. */
const optionNode = (property: FakeProperty, name: unknown) => {
  const found = property.options?.find((one) => one.name === name)
  return found === undefined ? null : { id: found.id, name: found.name, color: "default" }
}

const strings = (value: unknown): ReadonlyArray<string> =>
  Array.isArray(value) ? value.filter((one): one is string => typeof one === "string") : []

/** The most pages a relation gives with its page: past it, `has_more`. */
const RELATED_AT_MOST = 25

const valueNode = (world: FakeNotion, page: FakePage, property: FakeProperty) => {
  const { id, type } = property
  const value = page.properties[id]
  const given = (held: unknown) => ({ id, type, [type]: held })
  switch (type) {
    case "title":
      return given(titleOf(page))
    case "rich_text":
      return given(rich(typeof value === "string" ? value : ""))
    case "status":
    case "select":
      return given(optionNode(property, value))
    case "multi_select":
      return given(strings(value).flatMap((name) => optionNode(property, name) ?? []))
    case "people":
      return given(strings(value).map((one) => personNode(world, one)))
    case "date":
      return given(value === undefined ? null : { time_zone: null, ...record(value) })
    case "unique_id":
      return given({ prefix: property.prefix ?? null, number: value ?? null })
    case "number":
    case "url":
      return given(value ?? null)
    case "checkbox":
      return given(value === true)
    case "relation": {
      const all = strings(value)
      return {
        ...given(all.slice(0, RELATED_AT_MOST).map((one) => ({ id: one }))),
        has_more: all.length > RELATED_AT_MOST,
      }
    }
    case "formula":
      return given({ type: "string", string: value ?? null })
    case "created_time":
      return given(toTheMinute(page.createdAt))
  }
}

/** The one property of a page that is no row. */
const TITLE: FakeProperty = { id: "title", name: "title", type: "title" }

const propertiesOf = (world: FakeNotion, page: FakePage): ReadonlyArray<FakeProperty> =>
  sourceOf(world, page.source)?.properties ?? [TITLE]

/** The property `name` names, by its id as given or decoded, or by its name. */
const propertyNamed = (
  properties: ReadonlyArray<FakeProperty>,
  name: string,
): FakeProperty | undefined =>
  properties.find((one) => one.id === name || decodeURIComponent(one.id) === name) ??
  properties.find((one) => one.name === name)

/** A page read by its id or just written, with the properties `only` names; all when it names none. */
const pageNode = (world: FakeNotion, page: FakePage, only: ReadonlyArray<string>) => {
  const all = propertiesOf(world, page)
  const kept =
    only.length === 0
      ? all
      : only.map((name) => {
          const found = propertyNamed(all, name)
          if (found === undefined) throw invalid(`Could not find property with name or id: ${name}`)
          return found
        })
  const database = databaseOfSource(world, page.source)
  return {
    object: "page",
    id: page.id,
    created_time: toTheMinute(page.createdAt),
    last_edited_time: toTheMinute(page.editedAt),
    created_by: userRef(page.editedBy),
    last_edited_by: userRef(page.editedBy),
    cover: null,
    icon: page.icon === null ? null : { type: "emoji", emoji: page.icon },
    parent:
      page.source !== null
        ? {
            type: "data_source_id",
            data_source_id: page.source,
            database_id: database?.id ?? null,
          }
        : page.parent !== null
          ? { type: "page_id", page_id: page.parent }
          : { type: "workspace", workspace: true },
    in_trash: page.trashed,
    is_archived: false,
    is_locked: page.locked,
    properties: Object.fromEntries(kept.map((one) => [one.name, valueNode(world, page, one)])),
    url: urlOf(page),
    public_url: null,
  }
}

/** A page of a list: its title alone when `only` names nothing. */
const listedNode = (world: FakeNotion, page: FakePage, only: ReadonlyArray<string>) =>
  pageNode(world, page, only.length === 0 ? [TITLE.id] : only)

const propertyNode = (property: FakeProperty) => {
  const { id, name, type } = property
  const options = (property.options ?? []).map((one) => ({
    id: one.id,
    name: one.name,
    color: "default",
    description: null,
  }))
  const config = () => {
    switch (type) {
      case "status": {
        const groups = [...new Set((property.options ?? []).map((one) => one.group ?? ""))]
        return {
          options,
          groups: groups.map((group, index) => ({
            id: `${fakeId("option", 1000 + index)}`,
            name: group,
            color: "default",
            option_ids: (property.options ?? [])
              .filter((one) => one.group === group)
              .map((one) => one.id),
          })),
          default_option: options[0]?.name ?? null,
        }
      }
      case "select":
      case "multi_select":
        return { options }
      case "unique_id":
        return { prefix: property.prefix ?? null }
      case "number":
        return { format: "number" }
      case "formula":
        return { expression: "" }
      default:
        return {}
    }
  }
  return { id, name, description: null, type, [type]: config() }
}

const sourceNode = (database: FakeDatabase, source: FakeSource) => ({
  object: "data_source",
  id: source.id,
  cover: null,
  icon: null,
  title: rich(source.title),
  description: [],
  is_inline: false,
  database_type: null,
  properties: Object.fromEntries(source.properties.map((one) => [one.name, propertyNode(one)])),
  parent: { type: "database_id", database_id: database.id },
  database_parent: { type: "workspace", workspace: true },
  url: databaseUrlOf(database.id),
  public_url: null,
  in_trash: false,
})

const databaseNode = (database: FakeDatabase) => ({
  object: "database",
  id: database.id,
  title: rich(database.title),
  description: [],
  parent: { type: "workspace", workspace: true },
  is_inline: false,
  database_type: null,
  in_trash: false,
  is_locked: false,
  data_sources: database.sources.map(({ id, title }) => ({ id, name: title })),
  icon: null,
  cover: null,
  url: databaseUrlOf(database.id),
  public_url: null,
})

const viewNode = (database: FakeDatabase, id: string) => {
  const view = database.views.find((one) => one.id === id)
  if (view === undefined) throw missing("view", id)
  return {
    object: "view",
    id: view.id,
    parent: { type: "database_id", database_id: database.id },
    data_source_id: view.source,
    name: view.name,
    type: "table",
    url: databaseUrlOf(database.id, view.id),
    filter: view.filter,
    sorts: null,
    quick_filters: view.quickFilters,
    configuration: { type: "table", properties: [], wrap_cells: true },
  }
}

const markdownNode = (page: FakePage, transcript: boolean) => ({
  object: "page_markdown",
  id: page.id,
  markdown: page.markdown.replaceAll(TRANSCRIPT, () =>
    transcript ? (page.transcript ?? "") : `Transcript left out: ${urlOf(page)}`,
  ),
  truncated: page.truncated ?? false,
  unknown_block_ids: page.unknownBlocks ?? [],
})

/** A mention in a text, written with its address: `user://…`, or a page's. */
const MENTIONS =
  /(?<!\\)<mention(?:-[a-z]+)? url="([^"]*)"(?:\s*\/>|>([^<]*)<\/mention(?:-[a-z]+)?>)/g

/** A comment's text in pieces: its mentions of people apart, everything else as text. */
const commentText = (world: FakeNotion, body: string): ReadonlyArray<Json> => {
  const pieces: Array<Json> = []
  let from = 0
  for (const match of body.matchAll(MENTIONS)) {
    const user = world.users.find((one) => `user://${one.id}` === match[1])
    if (user === undefined) continue
    pieces.push(...rich(body.slice(from, match.index)), {
      type: "mention",
      mention: { type: "user", user: userRef(user.id) },
      annotations: PLAIN,
      plain_text: `@${user.name}`,
      href: null,
    })
    from = match.index + match[0].length
  }
  return [...pieces, ...rich(body.slice(from))]
}

const commentNode = (world: FakeNotion, page: FakePage, comment: FakeComment) => ({
  object: "comment",
  id: comment.id,
  parent: { type: "page_id", page_id: page.id },
  discussion_id: comment.discussion,
  created_time: toTheMinute(comment.at),
  last_edited_time: toTheMinute(comment.at),
  created_by: userRef(comment.author),
  rich_text: commentText(world, comment.body),
  display_name: {
    type: "user",
    resolved_name: world.users.find((one) => one.id === comment.author)?.name ?? null,
  },
  original_content_deleted: false,
  has_pending_attachments: false,
})

const PAGE_AT_MOST = 100

/** One page of `items`, after the cursor asked for: the id its last page ended before. */
const listOf = <A extends { readonly id: string }>(
  items: ReadonlyArray<A>,
  type: string,
  asked: { readonly size: unknown; readonly cursor: unknown },
  node: (item: A) => unknown,
) => {
  const size = asked.size === undefined || asked.size === null ? PAGE_AT_MOST : Number(asked.size)
  if (!Number.isInteger(size) || size < 1 || size > PAGE_AT_MOST) {
    throw invalid(`page_size should be between 1 and ${PAGE_AT_MOST}.`)
  }
  const { cursor } = asked
  const from =
    cursor === undefined || cursor === null ? 0 : items.findIndex((one) => one.id === cursor)
  if (from === -1) throw invalid("The start_cursor provided is invalid.")
  const next = items[from + size]
  return {
    object: "list",
    results: items.slice(from, from + size).map(node),
    next_cursor: next?.id ?? null,
    has_more: next !== undefined,
    type,
    [type]: {},
  }
}

// ——— What it is asked ———

const databaseFor = (world: FakeNotion, id: string): FakeDatabase => {
  const found = world.databases.find((one) => one.id === id && !one.hidden)
  if (found !== undefined) return found
  if (world.pages.some((one) => one.id === id && isVisible(world, one))) {
    throw invalid(
      `Provided database_id ${id} is a page, not a database. Use the pages API instead, or pass the ID of the database itself.`,
    )
  }
  throw missing("database", id)
}

const sourceFor = (world: FakeNotion, id: string) => {
  const database = databaseOfSource(world, id)
  const source = sourceOf(world, id)
  if (database === null || source === null || database.hidden) throw missing("data_source", id)
  return { database, source }
}

const pageFor = (world: FakeNotion, id: string): FakePage => {
  const found = world.pages.find((one) => one.id === id)
  if (found !== undefined && isVisible(world, found)) return found
  if (world.databases.some((one) => one.id === id && !one.hidden)) {
    throw invalid(
      `Provided ID ${id} is a database, not a page. Use the retrieve database API instead.`,
    )
  }
  throw missing("page", id)
}

/** The pages in place that I can see, the latest edit first. */
const pagesNow = (world: FakeNotion): ReadonlyArray<FakePage> =>
  world.pages
    .filter((one) => !one.trashed && isVisible(world, one))
    .toSorted((a, b) => b.editedAt - a.editedAt || a.id.localeCompare(b.id))

/** Refuses a body that holds anything but `fields`. */
const onlyFields = (body: Json, fields: ReadonlyArray<string>, where = "body") => {
  const other = Object.keys(body).find((one) => !fields.includes(one))
  if (other !== undefined) {
    throw invalid(`body failed validation: ${where}.${other} should be not present.`)
  }
}

const isEditedFirst = (sort: unknown): boolean => {
  const { timestamp, direction, ...rest } = record(sort)
  return (
    timestamp === "last_edited_time" && direction === "descending" && Object.keys(rest).length === 0
  )
}

const query = (
  world: FakeNotion,
  id: string,
  body: Json,
  only: ReadonlyArray<string>,
  now: number,
) => {
  const { source } = sourceFor(world, id)
  onlyFields(body, ["filter", "sorts", "start_cursor", "page_size"])
  const sorts = body.sorts ?? [{ timestamp: "last_edited_time", direction: "descending" }]
  if (!Array.isArray(sorts) || sorts.length !== 1 || !isEditedFirst(sorts[0])) {
    throw invalid("The fake Notion only sorts by last_edited_time, descending.")
  }
  let passes: (page: FakePage) => boolean
  try {
    passes = questionOf(body.filter, {
      me: world.me,
      now,
      named: (name) => propertyNamed(source.properties, name),
    })
  } catch (error) {
    if (error instanceof UnknownQuestion) throw invalid(error.message)
    throw error
  }
  return listOf(
    pagesNow(world).filter((one) => one.source === source.id && passes(one)),
    "page_or_data_source",
    { size: body.page_size, cursor: body.start_cursor },
    (one) => listedNode(world, one, only),
  )
}

const search = (world: FakeNotion, body: Json, only: ReadonlyArray<string>) => {
  onlyFields(body, ["query", "filter", "sort", "start_cursor", "page_size"])
  const words = typeof body.query === "string" ? body.query.toLowerCase() : ""
  const { property, value } = record(body.filter)
  if (
    body.filter !== undefined &&
    (property !== "object" || (value !== "page" && value !== "data_source"))
  ) {
    throw invalid("body.filter.value should be `page` or `data_source`.")
  }
  const found = [
    ...(value === "data_source"
      ? []
      : pagesNow(world)
          .filter((one) => `${one.title}${one.titleDate ?? ""}`.toLowerCase().includes(words))
          .map((one) => ({ id: one.id, node: () => listedNode(world, one, only) }))),
    ...(value === "page"
      ? []
      : world.databases
          .filter((one) => !one.hidden)
          .flatMap((database) =>
            database.sources
              .filter((one) => one.title.toLowerCase().includes(words))
              .map((one) => ({ id: one.id, node: () => sourceNode(database, one) })),
          )),
  ]
  return listOf(
    found,
    "page_or_data_source",
    { size: body.page_size, cursor: body.start_cursor },
    (one) => one.node(),
  )
}

// ——— What is written ———

/** What a write changes, and what Notion answers it. */
interface Done {
  readonly world: FakeNotion
  readonly body: unknown
  readonly wrote: FakeWrote
  /** The id of the page it created, which a 503 names. */
  readonly created: string | null
}

const mentionsIn = (text: string): ReadonlyArray<string> =>
  [...text.matchAll(MENTIONS)]
    .map((match) => match[1] ?? "")
    .filter((one) => /^(?:user|group|agent):\/\//.test(one))

const notified = (
  world: FakeNotion,
  wrote: FakeWrote,
  who: ReadonlyArray<string>,
): FakeNotion["notified"] => [
  ...world.notified,
  ...[...new Set(who)].map((one) => ({ page: wrote.page, who: one, by: wrote.kind })),
]

/** An address alone in a text: not in a link, a tag, nor code. */
const BARE = /(?<![("'<=\w/])https:\/\/[^\s<>()"'`]*[^\s<>()"'`.,;:!?]/g

/**
 * A text as Notion keeps it in a page: the bare address of a page I can see becomes a mention of
 * it, and a mention without a name takes the name of whom or what it names.
 */
const keptText = (world: FakeNotion, text: string): string =>
  text
    .split(/(```[\s\S]*?```|`[^`\n]*`)/)
    .map((piece, index) =>
      index % 2 === 1
        ? piece
        : piece
            .replace(BARE, (address) => {
              const id = parseAddress(address)?.id
              const page = world.pages.find((one) => one.id === id && isVisible(world, one))
              return page === undefined ? address : pageMention(page)
            })
            .replace(MENTIONS, (tag, address: string, name: string | undefined) => {
              const user = world.users.find((one) => `user://${one.id}` === address)
              const named = name === undefined || name === "" ? user?.name : name
              return named === undefined ? tag : `<mention url="${address}">${named}</mention>`
            }),
    )
    .join("")

const change = (
  world: FakeNotion,
  id: string,
  now: number,
  f: (page: FakePage) => FakePage,
): FakeNotion => ({
  ...world,
  pages: world.pages.map((one) =>
    one.id === id ? { ...f(one), editedAt: now, editedBy: world.me } : one,
  ),
})

const occurrences = (text: string, part: string): number => text.split(part).length - 1

/** The one place `old` is, replaced by `next`; refused as Notion does otherwise. */
const replaced = (text: string, update: Json): string => {
  onlyFields(update, ["old_str", "new_str", "replace_all_matches"], "body.content_updates")
  const { old_str: old, new_str: next } = update
  if (typeof old !== "string" || old === "" || typeof next !== "string") {
    throw invalid("body failed validation: old_str should be a non-empty string.")
  }
  const count = occurrences(text, old)
  if (count === 0) {
    const rest = "\n\nFetch the page again and base old_str on the current page text."
    throw toolError(
      `No matches found for ${old}.${rest}`,
      `No matches found for {normalizedOldStrs}.${rest}`,
    )
  }
  if (count > 1 && update.replace_all_matches !== true) {
    const rest = (field: string) =>
      `Set ${field} to true if you want to replace all occurrences, otherwise make your search string more specific to match only one occurrence.`
    throw toolError(
      `Multiple matches found for "${old}". Found ${count} matches. ${rest("replace_all_matches")}`,
      `Multiple matches found for "{normalizedOldStr}". Found {matchCount} matches. ${rest("{replaceAllMatchesField}")}`,
    )
  }
  return text.replaceAll(old, () => next)
}

/** `content` put in `text` at its position: at the end without one. */
const inserted = (text: string, content: string, insert: Json): string => {
  onlyFields(insert, ["content", "position", "after"], "body.insert_content")
  if (insert.position !== undefined && insert.after !== undefined) {
    throw invalid("Provide either `after` or `position`, not both.")
  }
  const position =
    insert.after === undefined
      ? record(insert.position ?? { type: "end" })
      : { type: "after_content", anchor: insert.after }
  const joined = (...parts: ReadonlyArray<string>) =>
    parts
      .map((one) => one.replace(/^\n+|\n+$/g, ""))
      .filter((one) => one !== "")
      .join("\n\n")
  if (position.type === "end") return joined(text, content)
  if (position.type === "start") return joined(content, text)
  const { anchor } = position
  if (position.type !== "after_content" && position.type !== "before_content") {
    throw invalid("body failed validation: position.type is not one of those there are.")
  }
  if (typeof anchor !== "string" || anchor === "" || occurrences(text, anchor) !== 1) {
    throw invalid("The anchor must match exactly one place on the page.")
  }
  const at = text.indexOf(anchor)
  if (at > 0 && text[at - 1] !== "\n") {
    throw invalid("The anchor must start at the beginning of a block.")
  }
  if (position.type === "before_content") return joined(text.slice(0, at), content, text.slice(at))
  const line = text.indexOf("\n", at + anchor.length)
  const end = line === -1 ? text.length : line
  return joined(text.slice(0, end), content, text.slice(end))
}

const writeText = (world: FakeNotion, id: string, body: Json, now: number): Done => {
  const page = pageFor(world, id)
  onlyFields(body, ["type", "markdown_version", "update_content", "insert_content"])
  const wrote = { kind: "page.text", page: page.id }
  let markdown = page.markdown
  let added: ReadonlyArray<string>
  if (body.type === "update_content") {
    const update = record(body.update_content)
    onlyFields(update, ["content_updates", "allow_deleting_content"], "body.update_content")
    const updates = update.content_updates
    if (!Array.isArray(updates) || updates.length === 0) {
      throw invalid("body failed validation: content_updates should be a non-empty list.")
    }
    for (const one of updates) markdown = keptText(world, replaced(markdown, record(one)))
    added = updates.flatMap((one) => {
      const already = mentionsIn(String(record(one).old_str))
      return mentionsIn(String(record(one).new_str)).filter((who) => !already.includes(who))
    })
    const children = (text: string) => occurrences(text, "<page ") + occurrences(text, "<database ")
    if (children(markdown) < children(page.markdown) && update.allow_deleting_content !== true) {
      throw invalid(
        "This operation would delete child pages or databases. Set allow_deleting_content to true to proceed.",
      )
    }
  } else if (body.type === "insert_content") {
    const insert = record(body.insert_content)
    if (typeof insert.content !== "string") {
      throw invalid("body failed validation: insert_content.content should be a string.")
    }
    markdown = inserted(markdown, keptText(world, insert.content), insert)
    added = mentionsIn(insert.content)
  } else {
    throw invalid("The fake Notion only takes update_content and insert_content.")
  }
  const after = change(world, page.id, now, (one) => ({ ...one, markdown }))
  return {
    world: { ...after, notified: notified(world, wrote, added) },
    body: markdownNode(pageFor(after, page.id), false),
    wrote,
    created: null,
  }
}

const plainOf = (value: unknown): string =>
  Array.isArray(value)
    ? value
        .map((one) => {
          const content = record(record(one).text).content
          return typeof content === "string" ? content : ""
        })
        .join("")
    : ""

/** What a property becomes with what was sent for it; `source` gains an option it lacked. */
const writtenValue = (
  world: FakeNotion,
  property: FakeProperty,
  sent: Json,
): { readonly value: unknown; readonly option: string | null } => {
  const { name, type } = property
  const value = sent[type]
  const wrong = invalid(`${name} is expected to be ${type}.`)
  if (value === undefined) throw wrong
  const kept = (one: unknown) => ({ value: one ?? undefined, option: null })
  /** The name of the option sent, by its name or its id. */
  const named = (one: unknown): string => {
    const { id, name: given } = record(one)
    const found = property.options?.find((held) => held.id === id || held.name === given)
    if (found !== undefined) return found.name
    if (typeof given === "string" && type !== "status") return given
    throw invalid(
      `${type === "status" ? "Status" : "Option"} option "${given ?? id}" does not exist.`,
    )
  }
  const isNew = (one: string) => !property.options?.some((held) => held.name === one)
  switch (type) {
    case "rich_text":
      if (!Array.isArray(value)) throw wrong
      return kept(plainOf(value) === "" ? null : plainOf(value))
    case "status":
    case "select": {
      if (value === null) return kept(null)
      const one = named(value)
      return { value: one, option: isNew(one) ? one : null }
    }
    case "multi_select": {
      if (!Array.isArray(value)) throw wrong
      const all = value.map(named)
      return { value: all, option: all.find(isNew) ?? null }
    }
    case "people": {
      if (!Array.isArray(value)) throw wrong
      const ids = value.map((one) => String(record(one).id))
      const unknown = ids.find((id) => !world.users.some((user) => user.id === id))
      if (unknown !== undefined) throw missing("user", unknown)
      return kept(ids)
    }
    case "relation":
      if (!Array.isArray(value)) throw wrong
      return kept(value.map((one) => pageFor(world, String(record(one).id)).id))
    case "date": {
      if (value === null) return kept(null)
      const { start, end } = record(value)
      if (typeof start !== "string" || Number.isNaN(Date.parse(start))) throw wrong
      return kept({ start, end: typeof end === "string" ? end : null })
    }
    case "number":
      if (value !== null && typeof value !== "number") throw wrong
      return kept(value)
    case "url":
      if (value !== null && typeof value !== "string") throw wrong
      return kept(value)
    case "checkbox":
      if (typeof value !== "boolean") throw wrong
      return kept(value)
    default:
      throw invalid(`${name} cannot be updated: it is a ${type}.`)
  }
}

const isQuiet = (body: Json): boolean => {
  if (body.notifications === undefined) return false
  const { mode } = record(body.notifications)
  if (mode !== "silent" && mode !== "default") {
    throw invalid("body.notifications.mode should be `default` or `silent`.")
  }
  return mode === "silent"
}

/** `page` with the properties `sent`, the options they add, and whom they name. */
const withProperties = (world: FakeNotion, page: FakePage, sent: Json) => {
  let title = { title: page.title, ...(page.titleDate ? { titleDate: page.titleDate } : {}) }
  const properties: Record<string, unknown> = { ...page.properties }
  const people: Array<string> = []
  let databases = world.databases
  for (const [name, given] of Object.entries(sent)) {
    const property = propertyNamed(propertiesOf(world, page), name)
    if (property === undefined) throw invalid(`${name} is not a property that exists.`)
    if (property.type === "title") {
      const value = record(given).title
      if (!Array.isArray(value)) throw invalid(`${property.name} is expected to be title.`)
      title = { title: plainOf(value) }
      continue
    }
    const { value, option } = writtenValue(world, property, record(given))
    if (property.type === "people") {
      const before = strings(page.properties[property.id])
      people.push(...strings(value).filter((one) => !before.includes(one)))
    }
    if (value === undefined) delete properties[property.id]
    else properties[property.id] = value
    if (option !== null) {
      // As the real one does: an option it did not have is added to the database.
      databases = databases.map((database) => ({
        ...database,
        sources: database.sources.map((source) =>
          source.id !== page.source
            ? source
            : {
                ...source,
                properties: source.properties.map((one) =>
                  one.id !== property.id
                    ? one
                    : {
                        ...one,
                        options: [
                          ...(one.options ?? []),
                          { id: fakeId("option", world.nextId), name: option },
                        ],
                      },
                ),
              },
        ),
      }))
    }
  }
  const { titleDate: _before, ...rest } = page
  return {
    page: { ...rest, ...title, properties },
    databases,
    people: people.map((one) => `user://${one}`),
  }
}

const writeProperties = (
  world: FakeNotion,
  id: string,
  body: Json,
  only: ReadonlyArray<string>,
  now: number,
): Done => {
  const page = pageFor(world, id)
  // `is_locked` for the trial's script alone (`essai.mjs`): Daive never sends it.
  onlyFields(body, ["properties", "notifications", "is_locked"])
  const quiet = isQuiet(body)
  const made = withProperties(world, page, record(body.properties))
  const locked = typeof body.is_locked === "boolean" ? body.is_locked : page.locked
  const after = {
    ...change(world, page.id, now, () => ({ ...made.page, locked })),
    databases: made.databases,
    nextId: world.nextId + 1,
  }
  const wrote = { kind: "page.properties", page: page.id }
  return {
    world: { ...after, notified: notified(world, wrote, quiet ? [] : made.people) },
    body: pageNode(after, pageFor(after, page.id), only),
    wrote,
    created: null,
  }
}

const createPage = (
  world: FakeNotion,
  body: Json,
  only: ReadonlyArray<string>,
  now: number,
): Done => {
  onlyFields(body, ["parent", "properties", "markdown", "markdown_version", "notifications"])
  const quiet = isQuiet(body)
  const parent = record(body.parent)
  onlyFields(parent, ["type", "page_id", "data_source_id"], "body.parent")
  if (body.markdown !== undefined && typeof body.markdown !== "string") {
    throw invalid("body.markdown should be a string.")
  }
  const text = typeof body.markdown === "string" ? body.markdown : ""
  const sourceId = typeof parent.data_source_id === "string" ? idOf(parent.data_source_id) : null
  const parentId = typeof parent.page_id === "string" ? idOf(parent.page_id) : null
  if ((sourceId === null) === (parentId === null)) {
    throw invalid("body.parent should name a page_id or a data_source_id.")
  }
  const source = sourceId === null ? null : sourceFor(world, sourceId).source
  const under = parentId === null ? null : pageFor(world, parentId)
  const number = source?.properties.find((one) => one.type === "unique_id")
  const highest = Math.max(
    0,
    ...(number === undefined
      ? []
      : world.pages
          .filter((one) => one.source === source?.id)
          .map((one) => Number(one.properties[number.id] ?? 0))),
  )
  const blank = plainPage({
    id: fakeId("page", world.nextId),
    title: "",
    source: source?.id ?? null,
    parent: under?.id ?? null,
    markdown: keptText(world, text),
    createdAt: now,
    editedAt: now,
    editedBy: world.me,
    properties: number === undefined ? {} : { [number.id]: highest + 1 },
  })
  const made = withProperties(world, blank, record(body.properties))
  const held = {
    ...world,
    databases: made.databases,
    nextId: world.nextId + 1,
    pages: [...world.pages, made.page],
  }
  const after =
    under === null
      ? held
      : change(held, under.id, now, (one) => ({
          ...one,
          markdown: [one.markdown, childTag(made.page)].filter((part) => part !== "").join("\n\n"),
        }))
  const wrote = { kind: "page.create", page: made.page.id }
  return {
    world: {
      ...after,
      notified: notified(world, wrote, quiet ? [] : [...mentionsIn(text), ...made.people]),
    },
    body: pageNode(after, pageFor(after, made.page.id), only),
    wrote,
    created: made.page.id,
  }
}

const createComment = (world: FakeNotion, body: Json, now: number): Done => {
  onlyFields(body, ["parent", "discussion_id", "markdown", "markdown_version"])
  const text = body.markdown
  if (typeof text !== "string" || text === "") {
    throw invalid("body.markdown should be a non-empty string.")
  }
  if ((body.parent === undefined) === (body.discussion_id === undefined)) {
    throw invalid("Provide either parent or discussion_id.")
  }
  const thread = typeof body.discussion_id === "string" ? idOf(body.discussion_id) : null
  const page =
    body.discussion_id === undefined
      ? pageFor(world, idOf(String(record(body.parent).page_id)) ?? "")
      : world.pages.find(
          (one) =>
            isVisible(world, one) && one.comments.some((comment) => comment.discussion === thread),
        )
  if (page === undefined) throw missing("discussion", String(body.discussion_id))
  const comment: FakeComment = {
    id: fakeId("comment", world.nextId),
    discussion: thread ?? fakeId("discussion", world.nextId),
    author: world.me,
    body: text,
    at: now,
    resolved: false,
  }
  const wrote = { kind: "comment.create", page: page.id }
  return {
    // Its page keeps its date: a comment does not move it.
    world: {
      ...world,
      nextId: world.nextId + 1,
      notified: notified(world, wrote, mentionsIn(text)),
      pages: world.pages.map((one) =>
        one.id === page.id ? { ...one, comments: [...one.comments, comment] } : one,
      ),
    },
    body: commentNode(world, page, comment),
    wrote,
    created: null,
  }
}

// ——— The routes ———

type Handler = (asked: {
  readonly world: FakeNotion
  readonly id: string
  readonly params: URLSearchParams
  readonly only: ReadonlyArray<string>
  readonly body: Json
  readonly now: number
}) => { readonly read: unknown } | { readonly done: Done }

const paging = (params: URLSearchParams) => ({
  size: params.get("page_size"),
  cursor: params.get("start_cursor"),
})

/** Every route the fake serves, `{id}` for an id. */
const ROUTES: Readonly<Record<string, Handler>> = {
  "GET /v1/databases/{id}": ({ world, id }) => ({ read: databaseNode(databaseFor(world, id)) }),
  "GET /v1/data_sources/{id}": ({ world, id }) => {
    const { database, source } = sourceFor(world, id)
    return { read: sourceNode(database, source) }
  },
  "POST /v1/data_sources/{id}/query": ({ world, id, body, only, now }) => ({
    read: query(world, id, body, only, now),
  }),
  "GET /v1/views": ({ world, params }) => {
    const [database, source] = ["database_id", "data_source_id"].map((name) =>
      idOf(params.get(name) ?? ""),
    )
    if (database == null && source == null) {
      throw invalid("At least one of database_id or data_source_id is required.")
    }
    const found =
      database == null ? sourceFor(world, source ?? "").database : databaseFor(world, database)
    const views = found.views.filter((one) => source == null || one.source === source)
    // References alone: a view's name and conditions are asked for one by one.
    return { read: listOf(views, "view", paging(params), ({ id }) => ({ object: "view", id })) }
  },
  "GET /v1/views/{id}": ({ world, id }) => {
    const found = world.databases.find(
      (one) => !one.hidden && one.views.some((view) => view.id === id),
    )
    if (found === undefined) throw missing("view", id)
    return { read: viewNode(found, id) }
  },
  "GET /v1/pages/{id}": ({ world, id, only }) => ({
    read: pageNode(world, pageFor(world, id), only),
  }),
  "GET /v1/pages/{id}/markdown": ({ world, id, params }) => ({
    read: markdownNode(pageFor(world, id), params.get("include_transcript") === "true"),
  }),
  "GET /v1/comments": ({ world, params }) => {
    const page = pageFor(world, idOf(params.get("block_id") ?? "") ?? "")
    const open = page.comments.filter((one) => !one.resolved).toSorted((a, b) => a.at - b.at)
    return {
      read: listOf(open, "comment", paging(params), (one) => commentNode(world, page, one)),
    }
  },
  "POST /v1/search": ({ world, body, only }) => ({ read: search(world, body, only) }),
  "POST /v1/pages": ({ world, body, only, now }) => ({ done: createPage(world, body, only, now) }),
  "PATCH /v1/pages/{id}": ({ world, id, body, only, now }) => ({
    done: writeProperties(world, id, body, only, now),
  }),
  "PATCH /v1/pages/{id}/markdown": ({ world, id, body, now }) => ({
    done: writeText(world, id, body, now),
  }),
  "POST /v1/comments": ({ world, body, now }) => ({ done: createComment(world, body, now) }),
}

/** Who the token is: mine, or a connection's, whose owner is the workspace. */
const meNode = (world: FakeNotion, personal: boolean) => ({
  object: "user",
  id: fakeId("user", 900),
  name: "Daive",
  avatar_url: null,
  type: "bot",
  bot: {
    owner: personal
      ? { type: "user", user: personNode(world, world.me) }
      : { type: "workspace", workspace: true },
    workspace_name: world.workspace.name,
    workspace_id: world.workspace.id,
    workspace_limits: { max_file_upload_size_in_bytes: 5_242_880 },
  },
})

const SAVED = "The change was saved, but the response could not be built in time."
const UNAVAILABLE = "Notion is unavailable, please try again later."

/** What the fake answers `request`. */
export const answer = (world: FakeNotion, request: FakeRequest): FakeAnswer => {
  const url = new URL(request.url, "http://127.0.0.1")
  const body = record(request.body)
  let id: string | null = null
  const path = url.pathname
    .split("/")
    .map((part) => {
      const read = idOf(part)
      if (read === null) return part
      id = read
      return "{id}"
    })
    .join("/")
  const route = `${request.method} ${path}`
  const cursor = body.start_cursor ?? url.searchParams.get("start_cursor")
  const named =
    id ??
    idOf(
      url.searchParams.get("block_id") ??
        url.searchParams.get("database_id") ??
        url.searchParams.get("data_source_id") ??
        "",
    )
  const reply = (
    status: number,
    answered: Json,
    more: Partial<Pick<FakeAnswer, "headers" | "world" | "wrote">> = {},
  ): FakeAnswer => ({
    status,
    body: { ...answered, request_id: fakeId("request", request.now % 0xffffff) },
    headers: {},
    world,
    wrote: null,
    asked: { route, id: named, cursor: typeof cursor === "string" ? cursor : null, status },
    ...more,
  })
  const refuse = (
    status: number,
    code: string,
    message: string,
    more: Json = {},
    rest: Parameters<typeof reply>[2] = {},
  ) => reply(status, { object: "error", status, code, message, ...more }, rest)

  if (world.down) return refuse(503, "service_unavailable", UNAVAILABLE)
  const token = /^Bearer (.+)$/.exec(request.authorization ?? "")?.[1]
  if (token !== FAKE_TOKEN && token !== FAKE_CONNECTION_TOKEN) {
    return refuse(401, "unauthorized", "API token is invalid.")
  }
  if (request.version === null) {
    return refuse(400, "missing_version", "Notion-Version header should be defined.")
  }
  if (request.version !== FAKE_VERSION) {
    return refuse(400, "validation_error", `The fake Notion only speaks ${FAKE_VERSION}.`)
  }
  if (world.limited !== null && request.now < world.limited.until) {
    const { status, until } = world.limited
    const seconds = String(Math.max(1, Math.ceil((until - request.now) / 1000)))
    return refuse(
      status,
      status === 429 ? "rate_limited" : "service_overload",
      status === 429
        ? "You have been rate limited. Please try again later."
        : "Notion is temporarily overloaded.",
      { additional_data: { retry_after: seconds } },
      { headers: { "retry-after": seconds } },
    )
  }
  if (route === "GET /v1/users/me") return reply(200, meNode(world, token === FAKE_TOKEN))
  const handler = ROUTES[route]
  if (handler === undefined) return refuse(400, "invalid_request_url", "Invalid request URL.")
  if (request.method !== "GET" && !isRecord(request.body)) {
    return refuse(400, "invalid_json", "Error parsing JSON body.")
  }
  try {
    const found = handler({
      world,
      id: id ?? "",
      params: url.searchParams,
      only: url.searchParams.getAll("filter_properties"),
      body,
      now: request.now,
    })
    if ("read" in found) return reply(200, record(found.read))
    const { done } = found
    if (world.unanswered === "none") {
      return reply(200, record(done.body), { world: done.world, wrote: done.wrote })
    }
    // Once: the write after it is answered as usual.
    if (world.unanswered === "lost") {
      return refuse(
        503,
        "service_unavailable",
        UNAVAILABLE,
        {},
        {
          world: { ...world, unanswered: "none" },
        },
      )
    }
    const told = world.unanswered === "saved"
    return refuse(
      503,
      "service_unavailable",
      told ? SAVED : UNAVAILABLE,
      told
        ? {
            additional_data: {
              retry_guidance: [
                "Retrieve the object to confirm the change.",
                "Do not repeat the write.",
              ],
              ...(done.created === null ? {} : { committed_resource_id: done.created }),
            },
          }
        : {},
      { world: { ...done.world, unanswered: "none" }, wrote: done.wrote },
    )
  } catch (error) {
    if (error instanceof Refusal) {
      return refuse(error.status, error.code, error.message, error.more)
    }
    throw error
  }
}
