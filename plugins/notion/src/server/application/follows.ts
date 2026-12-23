import { randomUUID } from "node:crypto"
import { isDeepStrictEqual } from "node:util"
import { Refused, type Text } from "@daive/sdk/contracts"
import { type Connection, type FileTooNew, PluginFiles, type RemoteError } from "@daive/sdk/server"
import {
  Effect,
  FileSystem,
  Option,
  Schema,
  type Scope,
  Semaphore,
  Stream,
  SubscriptionRef,
} from "effect"
import { NotionMessages as M } from "../../messages.ts"
import {
  Follow,
  type FollowedDatabase,
  type FollowInput,
  idOf,
  type Looked,
  OPENED_AT_MOST,
  parseAddress,
  USES,
} from "../../shared/index.ts"
import type { DatabaseSummary, NotionApi, NotionConnection } from "../adapters/rest.ts"
import { goneOf, guessShow, guessUse } from "../domain/guess.ts"
import { filterOfView } from "../domain/viewFilter.ts"

/**
 * What I follow, kept in `follows.json` of the plugin's data: on this machine alone, never in git.
 * It knows what I chose; whether it can still be read is `sources.ts`'s to say. Everything but
 * `look` and `save` answers from memory. The file written by another hand (a sandbox's seed, once
 * the plugin runs; a copy put back) is taken as it is, a second later at most.
 */

export const FOLLOWS_FILE = "follows.json"

export const FollowsFile = Schema.Struct({
  version: Schema.Literal(1),
  /**
   * The account the copy was last read with (`accountIdOf`); `null` before the first read. When the
   * token becomes another's, the store is emptied and what I follow stays.
   */
  account: Schema.NullOr(Schema.String),
  items: Schema.Array(Follow),
})
export type FollowsFile = typeof FollowsFile.Type

const decodeFollows = Schema.decodeUnknownEffect(Schema.fromJsonString(FollowsFile))

/** How often the file is looked at for a write by another hand. */
const LOOK_EVERY = "1 second"

export const NO_FOLLOWS: FollowsFile = { version: 1, account: null, items: [] }

/** A followed database. */
export type DatabaseFollow = Follow & { readonly what: FollowedDatabase }

export const isDatabase = (follow: Follow): follow is DatabaseFollow =>
  follow.what._tag === "Database"

export interface Follows {
  /** In the order I followed them. */
  readonly all: () => ReadonlyArray<Follow>
  readonly byId: (id: string) => Follow | null
  /** The database my notes go to; `null`: none chosen. */
  readonly notes: () => DatabaseFollow | null
  readonly account: () => string | null
  /** At once, then after each change. */
  readonly changes: Stream.Stream<void>
  /** What an address names (`LookAtAddress`), read from Notion: it follows and shows nothing. */
  readonly look: (input: {
    readonly address: string
    readonly source?: string
    readonly view?: string | null
  }) => Effect.Effect<Looked, Refused>
  /**
   * Follows `input`, or changes what I follow: checked (a name, an address read, properties of the
   * database, the most pages), its notes taken from the one that had them.
   */
  readonly save: (input: FollowInput) => Effect.Effect<Follow, Refused>
  readonly remove: (id: string) => Effect.Effect<void, Refused>
  /** Called by the sources alone, once Notion said who the token is. */
  readonly setAccount: (account: string) => Effect.Effect<void>
}

/**
 * The properties a page is read by: those of what it is shown by, else those of the first followed
 * thing on its source; `undefined` when none is. One answer for whoever reads its status.
 */
export const useOfPage = (
  items: ReadonlyArray<Follow>,
  source: string | null,
  shownBy: Follow | null,
): FollowedDatabase["use"] | undefined =>
  shownBy !== null && isDatabase(shownBy)
    ? shownBy.what.use
    : source === null
      ? undefined
      : items.filter(isDatabase).find(({ what }) => what.source === source)?.what.use

/** The id of the property `useOfPage` reads the status of a page from; `null`: none. */
export const statusOf = (...asked: Parameters<typeof useOfPage>): string | null =>
  useOfPage(...asked)?.status ?? null

/** The database `what` names, read the same way, or the page. */
const sameTarget = (a: Follow["what"], b: Follow["what"]): boolean =>
  a._tag === "Page"
    ? b._tag === "Page" && a.page === b.page
    : b._tag === "Database" && a.source === b.source && a.view === b.view

const sameList = (a: ReadonlyArray<unknown>, b: ReadonlyArray<unknown>): boolean =>
  a.length === b.length && a.every((one, at) => one === b[at])

/** Whether the properties `now` names are those `before` named: nothing to ask Notion then. */
const sameProperties = (before: FollowedDatabase, now: FollowedDatabase): boolean =>
  USES.every((use) => before.use[use] === now.use[use]) && sameList(before.show, now.show)

/** Why `follow` cannot be among `items`, `null` when it can. Pure. */
export const problemOf = (items: ReadonlyArray<Follow>, follow: FollowInput): Text | null => {
  const { id, name, what } = follow
  if (name.trim() === "") return M.text("follow.refused.name")
  const others = items.filter((one) => one.id !== id)
  if (id !== null && others.length === items.length) return M.text("follow.refused.missing")
  const twice = others.find((one) => sameTarget(one.what, what))
  if (twice !== undefined) return M.text("follow.refused.twice", { name: twice.name })
  const pages = others.filter((one) => one.what._tag === "Page").length
  return what._tag === "Page" && pages >= OPENED_AT_MOST
    ? M.text("follow.refused.tooMany", { max: OPENED_AT_MOST })
    : null
}

/** What I follow once `follow` is saved, in its place: my notes go to it alone when it says so. Pure. */
export const itemsWith = (items: ReadonlyArray<Follow>, follow: Follow): ReadonlyArray<Follow> => {
  const takesNotes = isDatabase(follow) && follow.what.notes
  const others = items.map((one) =>
    takesNotes && one.id !== follow.id && isDatabase(one) && one.what.notes
      ? { ...one, what: { ...one.what, notes: false } }
      : one,
  )
  return others.some((one) => one.id === follow.id)
    ? others.map((one) => (one.id === follow.id ? follow : one))
    : [...others, follow]
}

/**
 * Notion's answer for an id of the other sort (a page asked as a database) is that it does not
 * exist (404), or that the request is wrong (400).
 */
const isAnotherSort = (error: RemoteError): boolean =>
  error.reason === "missing" || error.status === 400

const refuse = (message: Text) => Effect.fail(new Refused({ message }))
const notFound = new Refused({ message: M.text("follow.refused.notFound") })

/** An id as the web gave it, safe in the path of a request. */
const idFrom = (text: string): Effect.Effect<string, Refused> => {
  const id = idOf(text)
  return id === null ? Effect.fail(notFound) : Effect.succeed(id)
}

export const makeFollows = ({
  api,
  connection,
}: {
  readonly api: NotionApi
  readonly connection: Connection<NotionConnection>
}): Effect.Effect<Follows, FileTooNew, PluginFiles | FileSystem.FileSystem | Scope.Scope> =>
  Effect.gen(function* () {
    const files = yield* PluginFiles
    const fs = yield* FileSystem.FileSystem
    const file = yield* files.file(FOLLOWS_FILE, {
      schema: FollowsFile,
      version: 1,
      empty: NO_FOLLOWS,
      mode: 0o600,
    })
    const held = yield* SubscriptionRef.make<FollowsFile>(yield* file.read)
    const lock = yield* Semaphore.make(1)
    const all = () => SubscriptionRef.getUnsafe(held).items
    const byId = (id: string) => all().find((one) => one.id === id) ?? null

    /** The time and the size of the file when it was last looked at. */
    let seen: string | null = null
    /**
     * Takes the file when it moved since: a watcher would miss one written before it starts. One
     * that does not read, half written for instance, is left until it moves again.
     */
    const lookAgain = Effect.gen(function* () {
      const info = yield* fs.stat(file.path)
      const at = Option.match(info.mtime, { onNone: () => 0, onSome: (time) => time.getTime() })
      const mark = `${at}:${info.size}`
      if (mark === seen) return
      seen = mark
      const read = yield* Effect.flatMap(fs.readFileString(file.path), decodeFollows)
      if (!isDeepStrictEqual(read, SubscriptionRef.getUnsafe(held))) {
        yield* SubscriptionRef.set(held, read)
      }
    }).pipe(Effect.ignore)
    yield* lock
      .withPermits(1)(lookAgain)
      .pipe(Effect.andThen(Effect.sleep(LOOK_EVERY)), Effect.forever, Effect.forkScoped)

    /**
     * One change of the file at a time, whole: in memory first, so that what left is out at once.
     * From what the file holds now, or another hand's write would be lost under it.
     */
    const change = <E>(f: (now: FollowsFile) => Effect.Effect<FollowsFile, E>) =>
      lock
        .withPermits(1)(
          Effect.gen(function* () {
            yield* lookAgain
            const before = yield* SubscriptionRef.get(held)
            const after = yield* f(before)
            if (after === before) return
            yield* SubscriptionRef.set(held, after)
            yield* file.write(after)
          }),
        )
        .pipe(Effect.uninterruptible)

    const connected = Effect.mapError(connection.current, ({ message }) => new Refused({ message }))
    const said = (error: RemoteError): Refused =>
      new Refused({ message: connection.failedOf(error, notFound.message).message })
    const pageNamed = (notion: NotionConnection, id: string) =>
      api
        .page(notion, id)
        .pipe(Effect.mapError((error) => (isAnotherSort(error) ? notFound : said(error))))

    /** The views I was told, since Daive started, that a part only of their filter is carried. */
    const saidPart = new Set<string>()

    const lookAtDatabase = Effect.fnUntraced(function* (
      notion: NotionConnection,
      database: DatabaseSummary,
      asked: {
        readonly source: string | null
        readonly view: string | null
        readonly chosen: boolean
      },
    ) {
      let view =
        asked.view === null ? null : yield* api.view(notion, asked.view).pipe(Effect.mapError(said))
      // An address may name the view of another database than the one it shows.
      if (view !== null && view.database !== database.id) return yield* notFound
      // Another source than the address's view: that view is not one of it.
      if (view !== null && !asked.chosen && asked.source !== null && view.source !== asked.source) {
        view = null
      }
      const id = view?.source ?? asked.source ?? database.sources[0]?.id
      if (id === undefined) return yield* notFound
      if (view === null && !database.sources.some((one) => one.id === id)) return yield* notFound
      const { filter, carried } =
        view === null ? ({ filter: null, carried: "none" } as const) : filterOfView(view)
      if (view !== null) {
        if (carried === "part") saidPart.add(view.id)
        else saidPart.delete(view.id)
      }
      const [source, views] = yield* Effect.all(
        [api.source(notion, id), api.views(notion, database.id)],
        { concurrency: "unbounded" },
      ).pipe(Effect.mapError(said))
      const rows = yield* api.rows(notion, { source, filter, properties: [], cursor: null }).pipe(
        Effect.mapError((error) =>
          // The filter of the view is the one part of that question Notion may not take.
          filter !== null && error.status === 400
            ? new Refused({ message: M.text("follow.refused.filter") })
            : said(error),
        ),
      )
      const use = guessUse(source.properties)
      return {
        _tag: "Database",
        title: database.title,
        sources: database.sources.some((one) => one.id === id)
          ? database.sources
          : [...database.sources, { id, title: source.title }],
        source,
        views: views.map((one) => ({ id: one.id, name: one.name })),
        view: view?.id ?? null,
        filter: carried,
        rows: { count: rows.rows.length, more: rows.next !== null },
        use,
        show: guessShow(source.properties, use),
      } satisfies Looked
    })

    const look = Effect.fn("notion.Follows.look")(function* (
      input: Parameters<Follows["look"]>[0],
    ) {
      const address = parseAddress(input.address)
      if (address === null) return yield* refuse(M.text("follow.refused.address"))
      const source = input.source === undefined ? null : yield* idFrom(input.source)
      const view =
        input.view === undefined
          ? address.view
          : input.view === null
            ? null
            : yield* idFrom(input.view)
      const notion = yield* connected
      // The address does not say whether it is a database: one is asked for first.
      const database = yield* api.database(notion, address.id).pipe(
        Effect.catchIf(isAnotherSort, () => Effect.succeed(null)),
        Effect.mapError(said),
      )
      if (database !== null) {
        return yield* lookAtDatabase(notion, database, {
          source,
          view,
          chosen: input.view !== undefined,
        })
      }
      const page = yield* pageNamed(notion, address.id)
      return { _tag: "Page", page: page.id, title: page.title, icon: page.icon } satisfies Looked
    })

    /** What I follow as Notion has it: read there, unless `before` was the same already. */
    const checked = Effect.fnUntraced(function* (
      what: Follow["what"],
      before: Follow["what"] | null,
    ) {
      const same = before !== null && sameTarget(before, what)
      /** `what` as it is kept: whether I took a part only of the filter is Daive's to say. */
      const kept = (database: FollowedDatabase, partly: boolean): FollowedDatabase => {
        const { partly: _said, ...rest } = database
        return partly ? { ...rest, partly } : rest
      }
      if (what._tag === "Page") {
        if (same) return what
        const page = yield* pageNamed(yield* connected, yield* idFrom(what.page))
        return { ...what, page: page.id }
      }
      // One I change was looked at again: I save it knowing what I was told of its view.
      const tookPart =
        same &&
        before._tag === "Database" &&
        (before.partly === true || (what.view !== null && saidPart.has(what.view)))
      if (same && before._tag === "Database" && sameProperties(before, what)) {
        return kept(what, tookPart)
      }
      const sourceId = yield* idFrom(what.source)
      const viewId = what.view === null ? null : yield* idFrom(what.view)
      const notion = yield* connected
      const source = yield* api.source(notion, sourceId).pipe(Effect.mapError(said))
      let partly = tookPart
      if (!same && viewId !== null) {
        const view = yield* api.view(notion, viewId).pipe(Effect.mapError(said))
        if (view.source !== source.id) return yield* notFound
        partly = filterOfView(view).carried === "part"
      }
      const properties = new Set(source.properties.map((one) => one.id))
      if (
        what.show.some((id) => !properties.has(id)) ||
        goneOf(source.properties, what.use).length > 0
      ) {
        return yield* refuse(M.text("follow.refused.property"))
      }
      return kept(
        { ...what, source: source.id, view: viewId, show: [...new Set(what.show)] },
        partly,
      )
    })

    const save = Effect.fn("notion.Follows.save")(function* (input: FollowInput) {
      const before = input.id === null ? null : byId(input.id)
      // Said before Notion is asked, and again once it answered: another save may have come first.
      const early = problemOf(all(), input)
      if (early !== null) return yield* refuse(early)
      const what = yield* checked(input.what, before?.what ?? null)
      const follow: Follow = {
        id: input.id ?? randomUUID(),
        name: input.name.trim(),
        what,
        workspace: input.workspace,
        outside: input.outside,
      }
      yield* change((now) => {
        const problem = problemOf(now.items, { ...follow, id: input.id })
        return problem === null
          ? Effect.succeed({ ...now, items: itemsWith(now.items, follow) })
          : refuse(problem)
      })
      return follow
    })

    const remove = Effect.fn("notion.Follows.remove")(function* (id: string) {
      yield* change((now) => {
        const items = now.items.filter((one) => one.id !== id)
        return items.length === now.items.length
          ? refuse(M.text("follow.refused.missing"))
          : Effect.succeed({ ...now, items })
      })
    })

    const setAccount = Effect.fn("notion.Follows.setAccount")(function* (account: string) {
      yield* change((now) => Effect.succeed(now.account === account ? now : { ...now, account }))
    })

    return {
      all,
      byId,
      notes: () =>
        all()
          .filter(isDatabase)
          .find((one) => one.what.notes) ?? null,
      account: () => SubscriptionRef.getUnsafe(held).account,
      changes: SubscriptionRef.changes(held).pipe(Stream.map(() => undefined)),
      look,
      save,
      remove,
      setAccount,
    }
  })
