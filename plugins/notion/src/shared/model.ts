import { SessionStatus, TargetActivity, Text, WorkspaceHint } from "@daive/sdk/contracts"
import { Schema } from "effect"
import { compactId } from "./address.ts"

/**
 * What every side knows of Notion: what I follow, a page and its text, and what the page of Daive
 * shows of them. Ids are Notion's, with their dashes. Dates are Notion's own strings.
 */

/** The plugin's id, and the kind of its targets (`notion.page`). */
export const PLUGIN_ID = "notion"

/** The kind of a page: a row of the store, a target of the catalog. */
export const PAGE = "page"
export const PAGE_KIND = `${PLUGIN_ID}.${PAGE}`

/** The page of a Notion page in Daive, under the plugin's own (`/p/notion`). */
export const PAGE_PATH = "/page/:id"
export const pageRoute = (id: string): string => `/p/${PLUGIN_ID}/page/${id}`

/** An id of Notion as the wire takes it: never a path. */
export const NotionId = Schema.String.check(
  Schema.isPattern(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/),
)

// ——— What a property holds ———

/** Where a status stands, whatever its name: Notion's own three groups. */
export const GROUPS = ["todo", "doing", "done"] as const
export const Group = Schema.Literals(GROUPS)
export type Group = typeof Group.Type

/** Someone, as Notion names them: `name` is `""` when it does not say. */
export const Person = Schema.Struct({ id: Schema.String, name: Schema.String })
export type Person = typeof Person.Type

/**
 * The value of a property of a page. An empty one says so (`""`, `null`, an empty list). `more`:
 * Notion gave only a part of the list, which is then never written.
 */
export const PropertyValue = Schema.Union([
  /** A title, a text, an address, an email, a phone, a unique id (`TASK-31`). */
  Schema.TaggedStruct("Text", { text: Schema.String }),
  Schema.TaggedStruct("Number", { number: Schema.NullOr(Schema.Number) }),
  Schema.TaggedStruct("Checkbox", { checked: Schema.Boolean }),
  /** A choice, or several. */
  Schema.TaggedStruct("Options", { options: Schema.Array(Schema.String) }),
  /** `group`: `null` when the database does not say it. */
  Schema.TaggedStruct("Status", {
    name: Schema.NullOr(Schema.String),
    group: Schema.NullOr(Group),
  }),
  /** `YYYY-MM-DD`, or with a time. */
  Schema.TaggedStruct("Date", {
    start: Schema.NullOr(Schema.String),
    end: Schema.NullOr(Schema.String),
  }),
  Schema.TaggedStruct("People", { people: Schema.Array(Person), more: Schema.Boolean }),
  /** The ids of the pages it names: naming one never shows it to Claude. */
  Schema.TaggedStruct("Relation", { pages: Schema.Array(Schema.String), more: Schema.Boolean }),
  /** What Daive only reads (a formula, a rollup, a file…), as text. */
  Schema.TaggedStruct("Other", { text: Schema.String }),
])
export type PropertyValue = typeof PropertyValue.Type

/** One option of a choice or of a status. */
export const PropertyOption = Schema.Struct({
  name: Schema.String,
  /** The group of a status's option; `null` for a choice. */
  group: Schema.NullOr(Group),
})
export type PropertyOption = typeof PropertyOption.Type

/** A property of a database: its id does not change when its name does. */
export const PropertyInfo = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  /** Notion's own type (`status`, `people`, `unique_id`…). */
  type: Schema.String,
  /** Of a `select`, a `multi_select` or a `status`; empty otherwise. */
  options: Schema.Array(PropertyOption),
})
export type PropertyInfo = typeof PropertyInfo.Type

/** A source of a database: its rows are pages, its properties theirs. */
export const DatabaseInfo = Schema.Struct({
  /** The id of the source (what rows are asked of), not of the database that holds it. */
  id: Schema.String,
  /** The id of the database that holds it: what an address names. */
  database: Schema.NullOr(Schema.String),
  title: Schema.String,
  url: Schema.String,
  properties: Schema.Array(PropertyInfo),
})
export type DatabaseInfo = typeof DatabaseInfo.Type

// ——— What I follow ———

/** The id of a property, or `null`: none. */
export const PropertyId = Schema.NullOr(Schema.String)

/** The four properties Daive gives a meaning to. */
export const USES = ["status", "person", "due", "key"] as const
export type Use = (typeof USES)[number]

export const FollowUse = Schema.Struct({
  status: PropertyId,
  person: PropertyId,
  due: PropertyId,
  key: PropertyId,
})
export type FollowUse = typeof FollowUse.Type

/** A database I follow, through one of its views when I named one. */
export const FollowedDatabase = Schema.TaggedStruct("Database", {
  /** The source its rows come from. */
  source: Schema.String,
  /** The view whose own filter it keeps; `null`: every row. */
  view: Schema.NullOr(Schema.String),
  /**
   * I followed it told that Daive carries a part only of the view's filter (`FilterCarried`), and
   * so more rows than the view shows. Set by Daive when it saves it, never read from the web.
   */
  partly: Schema.optionalKey(Schema.Boolean),
  use: FollowUse,
  /** What else it shows: ids, since a name may change. */
  show: Schema.Array(Schema.String),
  /** My notes go here: one followed thing at most. */
  notes: Schema.Boolean,
})
export type FollowedDatabase = typeof FollowedDatabase.Type

/** A page I follow alone, without its sub-pages. */
export const FollowedPage = Schema.TaggedStruct("Page", { page: Schema.String })
export type FollowedPage = typeof FollowedPage.Type

const FollowFields = {
  name: Schema.String,
  what: Schema.Union([FollowedDatabase, FollowedPage]),
  /** Where its work runs; `null`: I pick it at each start. */
  workspace: Schema.NullOr(WorkspaceHint),
  /** People outside my company write here: what it holds is read as text from outside. */
  outside: Schema.Boolean,
}

/** Something I follow: all it holds is shown to Claude for as long as I follow it. */
export const Follow = Schema.Struct({ id: Schema.String, ...FollowFields })
export type Follow = typeof Follow.Type

/** What `SaveFollow` takes: `id` `null` for a new one. */
export const FollowInput = Schema.Struct({ id: Schema.NullOr(Schema.String), ...FollowFields })
export type FollowInput = typeof FollowInput.Type

// ——— What an address names ———

/**
 * What of a view's filter Daive carries: it has none (`none`); all of it (`whole`); a part only,
 * since Notion takes two levels of conditions and it would need more (`part`), said before I follow.
 */
export const FilterCarried = Schema.Literals(["none", "whole", "part"])
export type FilterCarried = typeof FilterCarried.Type

/** What `LookAtAddress` found, for the dialog to offer. */
export const Looked = Schema.Union([
  Schema.TaggedStruct("Database", {
    title: Schema.String,
    /** Its sources: more than one asks me which. */
    sources: Schema.Array(Schema.Struct({ id: Schema.String, title: Schema.String })),
    /** The one looked at: the view's own, the one asked, else the first. */
    source: DatabaseInfo,
    views: Schema.Array(Schema.Struct({ id: Schema.String, name: Schema.String })),
    /** The view looked at; `null`: the whole source. */
    view: Schema.NullOr(Schema.String),
    filter: FilterCarried,
    /** The rows that view gives: `more` when there are others than those counted. */
    rows: Schema.Struct({ count: Schema.Number, more: Schema.Boolean }),
    /** The guessed choice, from the types of the properties. */
    use: FollowUse,
    show: Schema.Array(Schema.String),
  }),
  Schema.TaggedStruct("Page", {
    page: Schema.String,
    title: Schema.String,
    icon: Schema.NullOr(Schema.String),
  }),
])
export type Looked = typeof Looked.Type
export type LookedDatabase = Extract<Looked, { readonly _tag: "Database" }>

// ——— A page ———

/** A page of Notion, as a followed thing shows it. */
export const NotionPage = Schema.Struct({
  id: Schema.String,
  title: Schema.String,
  url: Schema.String,
  /** An emoji, never an image. */
  icon: Schema.NullOr(Schema.String),
  /** The source it is a row of; `null` for a page alone. */
  source: Schema.NullOr(Schema.String),
  /** `TASK-31`. */
  key: Schema.NullOr(Schema.String),
  /** The name of its status, and where it stands. */
  status: Schema.NullOr(Schema.String),
  group: Schema.NullOr(Group),
  /** Who has it: the first name when there are several. */
  person: Schema.NullOr(Schema.String),
  due: Schema.NullOr(Schema.String),
  /** By property id: those of `use` and `show` only. */
  properties: Schema.Record(Schema.String, PropertyValue),
  /** To the minute: two changes within one minute look alike. */
  editedAt: Schema.String,
})
export type NotionPage = typeof NotionPage.Type

/** An open comment of a page, as Notion gives it. */
export const PageComment = Schema.Struct({
  id: Schema.String,
  /** The thread it belongs to: what an answer names. */
  discussion: Schema.String,
  /** Its name, `""` when Notion does not give it. */
  author: Schema.String,
  /** Its id, `null` when Notion does not give it: who a write may name. */
  authorId: Schema.NullOr(Schema.String),
  text: Schema.String,
  at: Schema.String,
})
export type PageComment = typeof PageComment.Type

/** The text of a page as it was last read here. */
export const PageText = Schema.Struct({
  /** Notion's own Markdown, as it writes it: what a replacement must quote. */
  markdown: Schema.String,
  /** Notion cut it: the page is too long. */
  truncated: Schema.Boolean,
  /** How many of its blocks Markdown cannot say. */
  notShown: Schema.Number,
  comments: Schema.Array(PageComment),
  /** When it was read, epoch milliseconds. */
  readAt: Schema.Number,
})
export type PageText = typeof PageText.Type

/** The longest title a label or a notice shows. */
const LABEL_AT_MOST = 40

/** What names a page in a sentence: its key, else its title, cut. */
export const pageLabelOf = (page: Pick<NotionPage, "key" | "title">): string => {
  if (page.key !== null) return page.key
  const points = [...page.title]
  return points.length <= LABEL_AT_MOST
    ? page.title
    : `${points
        .slice(0, LABEL_AT_MOST - 1)
        .join("")
        .trimEnd()}…`
}

/**
 * The default name of what is made for a page (a branch, a worktree, a session): its key, else
 * `notion-` and the start of its id. Never its title, which someone else wrote.
 */
export const pageNameOf = (page: Pick<NotionPage, "key" | "id">): string =>
  page.key ?? `${PLUGIN_ID}-${compactId(page.id).slice(0, 8)}`

// ——— Changed since Claude read it ———

/** What of a page can change under a session. */
export const DRIFT_FIELDS = ["text", "title", "status"] as const
export const DriftField = Schema.Literals(DRIFT_FIELDS)
export type DriftField = typeof DriftField.Type

/** What changed in Notion since a session read the page, until I react. */
export const Drift = Schema.Struct({
  /** What moved, in the order of `DRIFT_FIELDS`. */
  fields: Schema.Array(DriftField),
  /** When Daive saw it last, epoch milliseconds. */
  at: Schema.Number,
  /** The sessions that read it and are still held, latest first: the first is told. */
  sessions: Schema.Array(Schema.String),
  /** The lines that changed, as a unified patch (`parsePatch` of the SDK); `""` when no text did. */
  patch: Schema.String,
})
export type Drift = typeof Drift.Type

// ——— What the page of Daive shows ———

/** Why something could not be read, and when it is read again. */
export const ReadFailure = Schema.Struct({
  /**
   * `refused`: the token; `connection`: it is a connection's token, not mine; `locked`: the vault
   * did not send it; `limited`, `unreachable`: later; `missing`: it can no longer be seen;
   * `failed`: anything else.
   */
  kind: Schema.Literals([
    "refused",
    "connection",
    "locked",
    "limited",
    "unreachable",
    "missing",
    "failed",
  ]),
  message: Text,
  /** Epoch milliseconds; `null` when no read is planned. */
  nextAt: Schema.NullOr(Schema.Number),
})
export type ReadFailure = typeof ReadFailure.Type

/** Something I follow, and how its reading goes. */
export const FollowState = Schema.Struct({
  follow: Follow,
  /** Its database; `null` for a page, or before its first read. */
  database: Schema.NullOr(DatabaseInfo),
  /** The page's icon, for a page followed alone. */
  icon: Schema.NullOr(Schema.String),
  /** How many rows are held here: so far, during the first read. */
  rows: Schema.Number,
  /** The first read is under way: `rows` still grows. */
  reading: Schema.Boolean,
  /** There are more rows than those kept (`ROWS_AT_MOST`). */
  cut: Schema.Boolean,
  /** When it was last read, epoch milliseconds; `null`: never. */
  readAt: Schema.NullOr(Schema.Number),
  /** The last read failed: what is held stays, greyed. */
  failure: Schema.NullOr(ReadFailure),
  /** The properties it used that are gone from the database. */
  gone: Schema.Array(Schema.Literals(USES)),
})
export type FollowState = typeof FollowState.Type

/** A page I opened, and until when Claude may read it. */
export const OpenedPage = Schema.Struct({
  id: Schema.String,
  /** `null` until it was read once. */
  title: Schema.NullOr(Schema.String),
  icon: Schema.NullOr(Schema.String),
  key: Schema.NullOr(Schema.String),
  /** When I last opened it, epoch milliseconds. */
  at: Schema.Number,
  /** When it stops being shown; `null` while a session works on it. */
  until: Schema.NullOr(Schema.Number),
})
export type OpenedPage = typeof OpenedPage.Type

/** What a note is about: the target I was looking at when I wrote it. */
export const NoteAbout = Schema.Struct({
  kind: Schema.String,
  id: Schema.String,
  /** `team/api!42`. */
  label: Schema.String,
  /** Its address at its source; `null` when it has none. */
  url: Schema.NullOr(Schema.String),
})
export type NoteAbout = typeof NoteAbout.Type

/** The id of a draft, made by the page that opens it: a name of file, never a path. */
export const NoteId = Schema.String.check(Schema.isPattern(/^[a-z0-9-]{1,64}$/))

const NoteFields = {
  id: NoteId,
  /** Its first line is the title. */
  text: Schema.String,
  about: Schema.NullOr(NoteAbout),
  /** Whether the note links `about`: the box I may untick. */
  link: Schema.Boolean,
}

/** What `SaveNoteDraft` takes, at each keystroke. */
export const NoteInput = Schema.Struct(NoteFields)
export type NoteInput = typeof NoteInput.Type

/** A note not yet known to be in Notion. */
export const NoteDraft = Schema.Struct({
  ...NoteFields,
  /**
   * `kept`: only here; `sending`: on its way; `uncertain`: Notion did not answer, it may be there
   * already, and only my `Send again` sends it once more.
   */
  state: Schema.Literals(["kept", "sending", "uncertain"]),
  savedAt: Schema.Number,
})
export type NoteDraft = typeof NoteDraft.Type

/** The note as Notion has it, or that nobody knows. */
export const NoteSent = Schema.Union([
  Schema.TaggedStruct("Sent", { page: Schema.String, url: Schema.String }),
  /** `look`: the address of my notes database, for me to see. */
  Schema.TaggedStruct("Uncertain", { look: Schema.String }),
])
export type NoteSent = typeof NoteSent.Type

/** Who the token is, and where. */
export const Account = Schema.Struct({
  user: Person,
  workspace: Schema.Struct({ id: Schema.String, name: Schema.String }),
})
export type Account = typeof Account.Type

/** What `WatchNotion` says. */
export const NotionState = Schema.Union([
  /** No token yet. */
  Schema.TaggedStruct("NotConfigured", {}),
  Schema.TaggedStruct("Ready", {
    /** `null` until Notion said who I am. */
    me: Schema.NullOr(Person),
    workspace: Schema.NullOr(Schema.String),
    /** Why nothing at all can be read (the token, the vault, the network); `null` otherwise. */
    failure: Schema.NullOr(ReadFailure),
    /** In the order I followed them. */
    followed: Schema.Array(FollowState),
    /** Those shown only because I opened them, latest opening first. */
    opened: Schema.Array(OpenedPage),
    notes: Schema.Struct({
      /** The followed database my notes go to (`Follow.id`); `null`: none chosen. */
      follow: Schema.NullOr(Schema.String),
      /** Latest first. */
      drafts: Schema.Array(NoteDraft),
    }),
    /** The pages that changed since Claude read them, by id: the badge counts them. */
    drifted: Schema.Array(Schema.String),
    /** `allowWrites`, now. */
    writes: Schema.Boolean,
  }),
])
export type NotionState = typeof NotionState.Type
export type NotionReady = Extract<NotionState, { readonly _tag: "Ready" }>

/** The most rows a followed database keeps: those edited last. */
export const ROWS_AT_MOST = 2000

/** The most rows a list shows. */
export const PAGES_AT_MOST = 500

/** A page in a list: itself, what Daive does on it, whether it changed under a session. */
export const PageItem = Schema.Struct({
  page: NotionPage,
  /** `null`: nothing works on it. */
  activity: Schema.NullOr(TargetActivity),
  drifted: Schema.Boolean,
})
export type PageItem = typeof PageItem.Type

export const PagesQuery = Schema.Struct({
  /** The id of what I follow. */
  follow: Schema.String,
  /** As I typed it (`filterOf`). */
  filter: Schema.String,
})
export type PagesQuery = typeof PagesQuery.Type

/** The rows that match: those that changed under a session, then those not done, latest edit first. */
export const PagesPage = Schema.Struct({
  /** `PAGES_AT_MOST` at most. */
  items: Schema.Array(PageItem),
  /** How many match, by group too, those past the most included. */
  total: Schema.Number,
  counts: Schema.Struct({
    todo: Schema.Number,
    doing: Schema.Number,
    done: Schema.Number,
    none: Schema.Number,
  }),
})
export type PagesPage = typeof PagesPage.Type

/** What Daive does on a page. */
export const PageWork = Schema.Struct({
  activity: Schema.NullOr(TargetActivity),
  /** The sessions its runs opened, latest first. */
  sessions: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      title: Schema.String,
      status: SessionStatus,
      createdAt: Schema.Number,
    }),
  ),
})
export type PageWork = typeof PageWork.Type

/** Why Claude may read a page without asking. */
export const ShownWhy = Schema.Union([
  /** I follow it, or the database it is a row of (`Follow.id`). */
  Schema.TaggedStruct("Followed", { follow: Schema.String }),
  /** I opened it: until then, `null` while a session works on it. */
  Schema.TaggedStruct("Opened", { until: Schema.NullOr(Schema.Number) }),
])
export type ShownWhy = typeof ShownWhy.Type

/** What the page of a page shows. */
export const PageDetail = Schema.Struct({
  page: NotionPage,
  /** The source it is a row of, for the names of its properties; `null` for a page alone. */
  database: Schema.NullOr(DatabaseInfo),
  /** `null` when its text was never read here. */
  text: Schema.NullOr(PageText),
  /** `null`: Claude may not read it without asking. */
  shown: Schema.NullOr(ShownWhy),
  work: PageWork,
  drift: Schema.NullOr(Drift),
  /** Sessions read it, but Daive already watches `WATCHED_AT_MOST` pages: a change is not told. */
  unwatched: Schema.Boolean,
  /** Nobody may edit it in Notion; the API still can. */
  locked: Schema.Boolean,
  failure: Schema.NullOr(ReadFailure),
})
export type PageDetail = typeof PageDetail.Type

/** The most pages watched for a change under a session: those read last. */
export const WATCHED_AT_MOST = 20

/** The most pages kept read one by one: followed alone, or opened. */
export const OPENED_AT_MOST = 50
