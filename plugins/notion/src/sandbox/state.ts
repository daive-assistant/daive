import { Schema } from "effect"
import { compactId, idOf } from "../shared/address.ts"

/**
 * The fake Notion's world: people, databases, views and pages, kept by the sandbox's `FakeStore`
 * under `fakes/notion/world.json`. Everything is made up: no real workspace, person or token.
 */

export const FakeUser = Schema.Struct({ id: Schema.String, name: Schema.String })
export type FakeUser = typeof FakeUser.Type

export const FakeOption = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  /** Of a status: the name of its group. */
  group: Schema.optionalKey(Schema.String),
})
export type FakeOption = typeof FakeOption.Type

export const FakeProperty = Schema.Struct({
  /** As Notion gives it, percent signs included (`%3AkWp`); `title` for the title. */
  id: Schema.String,
  name: Schema.String,
  type: Schema.Literals([
    "title",
    "rich_text",
    "status",
    "select",
    "multi_select",
    "people",
    "date",
    "unique_id",
    "number",
    "checkbox",
    "url",
    "relation",
    "formula",
    "created_time",
  ]),
  options: Schema.optionalKey(Schema.Array(FakeOption)),
  /** Of a `unique_id`. */
  prefix: Schema.optionalKey(Schema.String),
})
export type FakeProperty = typeof FakeProperty.Type

/** A source of a database: what holds its rows. The fake's databases have one or several. */
export const FakeSource = Schema.Struct({
  id: Schema.String,
  title: Schema.String,
  properties: Schema.Array(FakeProperty),
})
export type FakeSource = typeof FakeSource.Type

export const FakeView = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  source: Schema.String,
  /** As Notion's API gives it; `null` for none. */
  filter: Schema.Unknown,
  /** By property id: a condition, or `{}` when it is shown but not filled. */
  quickFilters: Schema.NullOr(Schema.Record(Schema.String, Schema.Unknown)),
})
export type FakeView = typeof FakeView.Type

export const FakeDatabase = Schema.Struct({
  id: Schema.String,
  title: Schema.String,
  sources: Schema.Array(FakeSource),
  views: Schema.Array(FakeView),
  /** I can no longer see it, nor its rows. */
  hidden: Schema.Boolean,
})
export type FakeDatabase = typeof FakeDatabase.Type

export const FakeComment = Schema.Struct({
  id: Schema.String,
  discussion: Schema.String,
  author: Schema.String,
  /** As it was written, in Markdown. */
  body: Schema.String,
  at: Schema.Number,
  /** Its thread is closed: Notion does not give it. */
  resolved: Schema.Boolean,
})
export type FakeComment = typeof FakeComment.Type

export const FakePage = Schema.Struct({
  id: Schema.String,
  title: Schema.String,
  /** A date mentioned at the end of its title: its title is then in several pieces. */
  titleDate: Schema.optionalKey(Schema.String),
  icon: Schema.NullOr(Schema.String),
  /** The source it is a row of, else the page it is under; both `null` at the top. */
  source: Schema.NullOr(Schema.String),
  parent: Schema.NullOr(Schema.String),
  /**
   * By property id, by its type: a text (`rich_text`, `url`, `formula`), an option's name
   * (`status`, `select`), names (`multi_select`), ids (`people`, `relation`), `{ start, end }`
   * (`date`), a number (`unique_id`, `number`), a boolean (`checkbox`). An empty one is absent.
   */
  properties: Schema.Record(Schema.String, Schema.Unknown),
  /** As Notion writes it. */
  markdown: Schema.String,
  truncated: Schema.optionalKey(Schema.Boolean),
  unknownBlocks: Schema.optionalKey(Schema.Array(Schema.String)),
  /** Of a meeting: stands for `TRANSCRIPT` in its text, given only when asked. */
  transcript: Schema.optionalKey(Schema.String),
  comments: Schema.Array(FakeComment),
  createdAt: Schema.Number,
  /** To the millisecond here; Notion gives it to the minute. */
  editedAt: Schema.Number,
  editedBy: Schema.String,
  locked: Schema.Boolean,
  trashed: Schema.Boolean,
  hidden: Schema.Boolean,
})
export type FakePage = typeof FakePage.Type

/** Where the transcript of a meeting is in its text. */
export const TRANSCRIPT = "{{transcript}}"

/** What Notion answers the next write, once. */
export const Unanswered = Schema.Literals([
  /** As usual. */
  "none",
  /** It is saved, the answer is a 503 that says so, with the id of a page it created. */
  "saved",
  /** It is saved, the answer is a 503 that says nothing. */
  "saved-untold",
  /** It is not saved, the answer is the same 503. */
  "lost",
])
export type Unanswered = typeof Unanswered.Type

export const FakeNotion = Schema.Struct({
  version: Schema.Literal(1),
  workspace: Schema.Struct({ id: Schema.String, name: Schema.String }),
  me: Schema.String,
  users: Schema.Array(FakeUser),
  databases: Schema.Array(FakeDatabase),
  pages: Schema.Array(FakePage),
  /** Notion does not answer (503) while true. */
  down: Schema.Boolean,
  /** Notion asks to wait until then: 429, or 529 when it is overloaded. */
  limited: Schema.NullOr(
    Schema.Struct({ status: Schema.Literals([429, 529]), until: Schema.Number }),
  ),
  unanswered: Unanswered,
  /** Whoever a write notified: a mention, or a property that names them, unless it was silent. */
  notified: Schema.Array(
    Schema.Struct({
      page: Schema.String,
      /** `user://<id>`, `group://<id>` or `agent://<id>`. */
      who: Schema.String,
      /** The kind of the write (`page.text`). */
      by: Schema.String,
    }),
  ),
  /** The next number to make an id of. */
  nextId: Schema.Number,
})
export type FakeNotion = typeof FakeNotion.Type

/** The key of the world in the `FakeStore`. */
export const WORLD_KEY = "world"

/** What the fake was asked: how many times per route, and the latest questions, the last one last. */
export const Asked = Schema.Struct({
  counts: Schema.Record(Schema.String, Schema.Number),
  latest: Schema.Array(
    Schema.Struct({
      /** `GET /v1/pages/{id}`. */
      route: Schema.String,
      /** What its path or its question names; `null` for none. */
      id: Schema.NullOr(Schema.String),
      cursor: Schema.NullOr(Schema.String),
      status: Schema.Number,
    }),
  ),
})
export type Asked = typeof Asked.Type
export type AskedOne = Asked["latest"][number]

export const ASKED_KEY = "asked"
export const NOTHING_ASKED: Asked = { counts: {}, latest: [] }
const LATEST_AT_MOST = 500

/** `asked` with `one` more. */
export const askedWith = (asked: Asked, one: AskedOne): Asked => ({
  counts: { ...asked.counts, [one.route]: (asked.counts[one.route] ?? 0) + 1 },
  latest: [...asked.latest, one].slice(-LATEST_AT_MOST),
})

/** The first eight digits of a made-up id tell what it is of; the rest is its number. */
const PREFIXES = {
  user: "e5",
  workspace: "a0",
  database: "db",
  source: "d5",
  view: "fe",
  page: "9a",
  option: "0b",
  comment: "c0",
  discussion: "dc",
  block: "b1",
  request: "4e",
} as const

/** A made-up id, the same for the same number. */
export const fakeId = (of: keyof typeof PREFIXES, n: number): string => {
  const digits = n.toString(16)
  return `${PREFIXES[of]}${digits.padStart(6, "0").slice(-6)}-0000-4000-8000-${digits.padStart(12, "0")}`
}

/** The address of a page, its title in it as Notion writes it. */
export const urlOf = (page: { readonly id: string; readonly title: string }): string => {
  const slug = page.title.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "")
  return `https://app.notion.com/p/${slug === "" ? "" : `${slug}-`}${compactId(page.id)}`
}

/** The address of a database, through one of its views when there is one. */
export const databaseUrlOf = (database: string, view: string | null = null): string =>
  `https://app.notion.com/p/${compactId(database)}${view === null ? "" : `?v=${compactId(view)}`}`

/** A mention of a page or of someone, as Notion writes it in a text. */
export const pageMention = (page: { readonly id: string; readonly title: string }): string =>
  `<mention url="https://app.notion.com/p/${compactId(page.id)}">${page.title}</mention>`
export const userMention = (user: FakeUser): string =>
  `<mention url="user://${user.id}">${user.name}</mention>`

/** The tag of a page in the text of the one it is under. */
export const childTag = (page: { readonly id: string; readonly title: string }): string =>
  `<page url="https://app.notion.com/p/${compactId(page.id)}">${page.title}</page>`

export const databaseOfSource = (world: FakeNotion, source: string | null): FakeDatabase | null =>
  world.databases.find((one) => one.sources.some((held) => held.id === source)) ?? null

export const sourceOf = (world: FakeNotion, id: string | null): FakeSource | null =>
  world.databases.flatMap((one) => one.sources).find((one) => one.id === id) ?? null

/** Whether I can see it: neither it nor its database was taken back. */
export const isVisible = (world: FakeNotion, page: FakePage): boolean =>
  !page.hidden && databaseOfSource(world, page.source)?.hidden !== true

/** The key of a row (`TASK-31`), or `null`. */
export const keyOf = (world: FakeNotion, page: FakePage): string | null => {
  const property = sourceOf(world, page.source)?.properties.find((one) => one.type === "unique_id")
  const number = property === undefined ? undefined : page.properties[property.id]
  return typeof number === "number" ? `${property?.prefix ?? "ID"}-${number}` : null
}

/** The page `name` names, by its key or its id; dies when the world has none. */
export const pageNamed = (world: FakeNotion, name: string): FakePage => {
  const id = idOf(name)
  const found = world.pages.find((one) =>
    id === null ? keyOf(world, one)?.toLowerCase() === name.trim().toLowerCase() : one.id === id,
  )
  if (found === undefined) throw new Error(`The fake Notion has no page ${name}.`)
  return found
}
