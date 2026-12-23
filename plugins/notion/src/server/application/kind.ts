import {
  FieldReadFailed,
  isTextKey,
  type StageInfo,
  TargetMissing,
  TargetUnreachable,
  workspaceOfHint,
} from "@daive/sdk/contracts"
import { Catalog, type TargetKind, targetKind } from "@daive/sdk/server"
import { Effect, type Scope, Stream } from "effect"
import { NotionMessages as M } from "../../messages.ts"
import {
  type Follow,
  GROUPS,
  type Group,
  PAGE,
  PAGE_KIND,
  type PageText,
  pageLabelOf,
  pageNameOf,
  pageRoute,
  parseAddress,
} from "../../shared/index.ts"
import { commentsTextOf } from "../domain/reading.ts"
import type { Drifts } from "./drift.ts"
import { type Follows, isDatabase, statusOf } from "./follows.ts"
import type { Pages } from "./pages.ts"
import type { Shown } from "./shown.ts"
import type { HeldPage, Sources } from "./sources.ts"

/**
 * The kind of target `notion.page` (`PAGE`), whose targets are `sources.published` (entity
 * `HeldPage`), published by the plugin so that their number stays bounded:
 *
 * - `identify`: labelled by `pageLabelOf`, named by `pageNameOf`, never by the title, which someone
 *   else wrote; its page is `pageRoute`.
 * - `trust: "team"`; `outside` when the followed thing says so. Stages: `GROUPS`.
 * - fields: `status`, `person`, `due`, `key`, `database`, `edited_at`, and, lazy, `text` and
 *   `comments`.
 * - `resolve` and both lazy fields refuse a page that is not shown (`shown.notShown`), whoever
 *   asks: otherwise the catalog would be a way to read it without a card. So does what is
 *   published. A `text` that is given goes to `drifts.given`, for the run that is starting.
 * - `parse`: an address of Notion (`parseAddress`), its id alone, or the key or the id of a page
 *   shown, with no request.
 * - `mentions`: the keys a branch holds; `workspaceFor`: the followed thing's own, else `Pick`.
 * - `groups`: the followed databases, by `Follow.id`; `whoOf`: the person; `follow`: the pages of a
 *   space are kept read (`sources.keep`), never shown by it.
 */

const STAGES: Readonly<Record<Group, StageInfo>> = {
  todo: {
    id: "todo",
    label: M.text("stage.todo"),
    rule: M.text("stage.todo.rule"),
    tone: "neutral",
  },
  doing: {
    id: "doing",
    label: M.text("stage.doing"),
    rule: M.text("stage.doing.rule"),
    tone: "warn",
  },
  done: { id: "done", label: M.text("stage.done"), rule: M.text("stage.done.rule"), tone: "ok" },
}

/**
 * Whether people outside my company write where `held` comes from: the thing it is followed by, or
 * any I follow on its database, since a page out of a view's filter has the same authors. Of a page
 * nothing I follow holds, Daive does not know where it comes from (it may be under one they write
 * in): it is theirs as soon as they write in anything I follow.
 */
export const isOutside = (
  { page, follow }: Pick<HeldPage, "page" | "follow">,
  follows: ReadonlyArray<Follow>,
): boolean => {
  const from = [
    ...(follow === null ? [] : [follow]),
    ...follows.filter(({ what }) =>
      what._tag === "Page" ? what.page === page.id : what.source === page.source,
    ),
  ]
  return (from.length === 0 ? follows : from).some((one) => one.outside)
}

/** What a branch may name of a page: `TASK-31`, a word of it, whatever its case. */
const keysIn = (branch: string): ReadonlyArray<string> => [
  ...new Set(
    [...branch.matchAll(/(?<![A-Za-z0-9])[A-Za-z][A-Za-z0-9]*-[1-9][0-9]*(?![A-Za-z0-9])/g)].map(
      ([key]) => key.toUpperCase(),
    ),
  ),
]

const notShown = M.text("shown.notShown")
const NOT_FOUND = "notion.state.notFound"

export const pageKind = (input: {
  readonly follows: Follows
  readonly shown: Shown
  readonly sources: Sources
  readonly pages: Pages
  readonly drifts: Drifts
  /** The followed databases, besides `HeldPage.follow`, a page is a row of, by `Follow.id`. */
  readonly alsoIn: (id: string) => ReadonlyArray<string>
}): TargetKind<HeldPage> => {
  const { follows, shown, sources, pages, drifts } = input

  /** The text of a page and its comments, from the copy, else from Notion: refused when not shown. */
  const textOf = ({ page }: HeldPage): Effect.Effect<PageText, FieldReadFailed> =>
    Effect.gen(function* () {
      const refused = new FieldReadFailed({ message: notShown })
      if (!shown.has(page.id)) return yield* refused
      const text =
        (yield* sources.text(page.id)) ??
        (yield* pages.read(page.id).pipe(
          Effect.map((read) => read.text),
          Effect.mapError(({ message }) => new FieldReadFailed({ message })),
        ))
      // It may have been taken back while it was read.
      return shown.has(page.id) ? text : yield* refused
    })

  return targetKind<HeldPage>({
    kind: PAGE,
    label: M.text("kind.page"),
    plural: M.text("kind.pages"),
    modelName: "Notion page",
    trust: "team",
    fields: {
      status: {
        type: "string",
        label: M.text("field.status"),
        description: "The name of its status, or null.",
        trust: "team",
      },
      person: {
        type: "string",
        label: M.text("field.person"),
        description: "The name of who has it, or null.",
        trust: "team",
      },
      due: {
        type: "date",
        label: M.text("field.due"),
        description: "When it is due, or null.",
        trust: "own",
      },
      key: {
        type: "string",
        label: M.text("field.key"),
        description: "Its key in its database, e.g. TASK-31, or null.",
        trust: "own",
      },
      database: {
        type: "string",
        label: M.text("field.database"),
        description: "The title of the database it is a row of, or null.",
        trust: "team",
      },
      edited_at: {
        type: "date",
        label: M.text("field.editedAt"),
        description: "When it was last edited in Notion, to the minute.",
        trust: "own",
      },
      text: {
        type: "markdown",
        label: M.text("field.text"),
        description: "Its text, in the Markdown Notion writes.",
        trust: "team",
        read: (held) =>
          Effect.gen(function* () {
            const { markdown } = yield* textOf(held)
            yield* drifts.given({
              page: held.page.id,
              snapshot: {
                title: held.page.title,
                status: held.page.status,
                statusOf: statusOf(follows.all(), held.page.source, held.follow),
                text: markdown,
              },
              session: null,
            })
            return markdown
          }),
      },
      comments: {
        type: "markdown",
        label: M.text("field.comments"),
        description: "Its open comments, the last ones when there are many.",
        trust: "team",
        read: (held) => Effect.map(textOf(held), ({ comments }) => commentsTextOf(comments)),
      },
    },
    stages: GROUPS.map((group) => STAGES[group]),
    identify: ({ page }) => ({
      id: page.id,
      // A title stands on one line, and one that says nothing gives way to the name.
      label:
        pageLabelOf({ ...page, title: page.title.replace(/\s+/g, " ").trim() }) || pageNameOf(page),
      title: page.title,
      url: page.url,
      href: pageRoute(page.id),
      name: pageNameOf(page),
    }),
    values: ({ page, database }) => ({
      status: page.status,
      person: page.person,
      due: page.due,
      key: page.key,
      database: database?.title ?? null,
      edited_at: page.editedAt,
    }),
    stagesOf: ({ page }) => (page.group === null ? [] : [page.group]),
    outside: (held) => isOutside(held, follows.all()),
    resolve: (id) =>
      Effect.gen(function* () {
        const missing = (message = notShown) =>
          new TargetMissing({ ref: { kind: PAGE_KIND, id }, message })
        if (!shown.has(id)) return yield* missing()
        const held =
          (yield* sources.held(id)) ??
          (yield* pages.read(id).pipe(
            Effect.map((read) => read.held),
            Effect.mapError(({ message }) =>
              isTextKey(message) && message.key === NOT_FOUND
                ? missing(M.text("kind.missing"))
                : new TargetUnreachable({ message }),
            ),
          ))
        return shown.has(id) ? held : yield* missing()
      }),
    parse: (text) =>
      Effect.sync(() => {
        const address = parseAddress(text)
        // With a view, it is a database.
        if (address !== null) {
          return address.view === null ? { kind: PAGE_KIND, id: address.id } : null
        }
        const id = shown.find(text)
        return id !== null && shown.has(id) ? { kind: PAGE_KIND, id } : null
      }),
    mentions: (branch) =>
      keysIn(branch).flatMap((key) => {
        const id = shown.find(key)
        return id === null || !shown.has(id) ? [] : [id]
      }),
    workspaceFor: ({ follow }, workspaces) => {
      const hint = follow?.workspace ?? null
      const found = hint === null ? null : workspaceOfHint(hint, workspaces)
      return found === null
        ? { _tag: "Pick", options: workspaces.map(({ id }) => id), linked: [] }
        : { _tag: "Found", workspace: found.id }
    },
    groups: {
      label: M.text("kind.database"),
      plural: M.text("kind.databases"),
      offered: follows.changes.pipe(
        Stream.map(() =>
          follows
            .all()
            .filter(isDatabase)
            .map(({ id, name }) => ({ id, label: name })),
        ),
      ),
      of: ({ page, follow }) => [
        ...new Set([
          ...(follow !== null && isDatabase(follow) ? [follow.id] : []),
          ...input.alsoIn(page.id),
        ]),
      ],
    },
    whoOf: ({ page }) => page.person,
    // A followed database is read whole already.
    follow: ({ targets }) => sources.keep(targets.map(({ id }) => id)),
  })
}

/** Registers the kind and publishes its pages for as long as the plugin is loaded. */
export const registerKind = (input: {
  readonly follows: Follows
  readonly shown: Shown
  readonly sources: Sources
  readonly pages: Pages
  readonly drifts: Drifts
}): Effect.Effect<void, never, Catalog | Scope.Scope> =>
  Effect.gen(function* () {
    const { follows, shown, sources } = input
    const catalog = yield* Catalog
    let alsoIn: ReadonlyMap<string, ReadonlyArray<string>> = new Map()

    /** The databases each page is a row of, read only for those I follow through several views. */
    const readAlsoIn = Effect.gen(function* () {
      const databases = follows.all().filter(isDatabase)
      const several = databases.filter(({ id, what }) =>
        databases.some((one) => one.id !== id && one.what.source === what.source),
      )
      const found = new Map<string, Array<string>>()
      for (const { id } of several) {
        for (const { page } of yield* sources.rows(id)) {
          found.set(page.id, [...(found.get(page.id) ?? []), id])
        }
      }
      alsoIn = found
    })

    yield* catalog.registerTargetKind(pageKind({ ...input, alsoIn: (id) => alsoIn.get(id) ?? [] }))
    yield* catalog.publish(
      PAGE,
      Stream.zipLatest(sources.published, shown.changes).pipe(
        Stream.mapEffect(([held]) =>
          Effect.as(
            readAlsoIn,
            held.filter(({ page }) => shown.has(page.id)),
          ),
        ),
      ),
    )
  })
