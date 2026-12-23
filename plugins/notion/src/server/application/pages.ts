import { isDeepStrictEqual } from "node:util"
import { Refused } from "@daive/sdk/contracts"
import type { Connection } from "@daive/sdk/server"
import { Effect, Stream } from "effect"
import { NotionMessages as M } from "../../messages.ts"
import {
  filterOf,
  type NotionPage,
  PAGES_AT_MOST,
  type PageDetail,
  type PagesPage,
  type PagesQuery,
  type PageText,
  pageMatches,
} from "../../shared/index.ts"
import type { NotionApi, NotionConnection } from "../adapters/rest.ts"
import type { Drifts } from "./drift.ts"
import { type Follows, isDatabase } from "./follows.ts"
import type { Shown } from "./shown.ts"
import type { HeldPage, Sources } from "./sources.ts"
import type { Work } from "./work.ts"

/**
 * What the pages of Daive show of the copy, my gestures on a page, and the one read of a page for
 * Claude, shown or not: who may ask for it is the tools' and the kind's to check, never this.
 *
 * `shown.open` checks nothing: `open` calls it once Notion gave the page, or the copy holds it. A
 * page that does not exist is refused with `state.notFound`, the key the web knows it by.
 */

/** A page read whole. */
export interface PageRead {
  readonly held: HeldPage
  readonly text: PageText
  /** Notion could not be reached: this is what the copy held. */
  readonly fromCopy: boolean
}

export interface Pages {
  /** `WatchPages`: what changed under a session first, then what is not done, latest edit first. */
  readonly list: (query: PagesQuery) => Stream.Stream<PagesPage, Refused>
  /** `WatchPage`: on screen for as long as it is watched. Shows nothing. */
  readonly watch: (id: string) => Stream.Stream<PageDetail, Refused>
  /**
   * `OpenPage`, my gesture: shows the page and reads it. When Notion says it does not exist, it is
   * not shown and this is refused; offline, one the copy holds opens all the same.
   */
  readonly open: (id: string) => Effect.Effect<void, Refused>
  /** `ClosePage`, my gesture. */
  readonly close: (id: string) => Effect.Effect<void>
  /** Its title and icon alone, for the card that asks me: never given to Claude. */
  readonly title: (
    id: string,
  ) => Effect.Effect<{ readonly title: string; readonly icon: string | null }, Refused>
  /**
   * The page, its text and its comments, read from Notion now. One that is shown goes through the
   * copy (and falls back on it offline); any other is read for this once, and nothing of it is
   * kept nor shown.
   */
  readonly read: (
    id: string,
    options?: { readonly transcript?: boolean },
  ) => Effect.Effect<PageRead, Refused>
}

const notFound = new Refused({ message: M.text("state.notFound") })
const notFollowed = new Refused({ message: M.text("list.missing") })

/** How many pages stand in each group. Pure. */
const countsOf = (pages: ReadonlyArray<NotionPage>): PagesPage["counts"] => {
  const counts = { todo: 0, doing: 0, done: 0, none: 0 }
  for (const { group } of pages) counts[group ?? "none"] += 1
  return counts
}

export const makePages = ({
  api,
  connection,
  follows,
  shown,
  work,
  drifts,
  sources,
}: {
  readonly api: NotionApi
  readonly connection: Connection<NotionConnection>
  readonly follows: Follows
  readonly shown: Shown
  readonly work: Work
  readonly drifts: Drifts
  readonly sources: Sources
}): Effect.Effect<Pages> =>
  Effect.sync(() => {
    /** What `now` gives, at once then each time it is another. */
    const kept = <A>(now: Effect.Effect<A, Refused>): Stream.Stream<A, Refused> =>
      Stream.mergeAll(
        [sources.changes, follows.changes, shown.changes, work.changes, drifts.changes],
        { concurrency: "unbounded" },
      ).pipe(
        Stream.debounce("50 millis"),
        Stream.mapEffect(() => now),
        Stream.changesWith((a, b) => isDeepStrictEqual(a, b)),
      )

    /** Why the last read of the page `id` failed: its own, or that of all of Notion. */
    const whyUnread = (id: string) => (sources.failureOf(id) ?? sources.failure())?.kind

    const list = ({ follow, filter }: PagesQuery): Stream.Stream<PagesPage, Refused> => {
      const parsed = filterOf(filter)
      if (parsed._tag === "Error") {
        return Stream.fail(new Refused({ message: parsed.error.message }))
      }
      return kept(
        Effect.gen(function* () {
          const what = follows.byId(follow)
          if (what === null || !isDatabase(what)) return yield* notFollowed
          const me = sources.account()?.user.name ?? null
          const pages = (yield* sources.rows(follow))
            .map((held) => held.page)
            .filter((page) => pageMatches(parsed.filter, page, me))
          const drifted = new Set(drifts.drifted())
          const rank = (page: NotionPage) =>
            drifted.has(page.id) ? 0 : page.group === "done" ? 2 : 1
          return {
            // Those of one rank stay as they came: latest edit first.
            items: pages
              .toSorted((a, b) => rank(a) - rank(b))
              .slice(0, PAGES_AT_MOST)
              .map((page) => ({
                page,
                activity: work.of(page.id).activity,
                drifted: drifted.has(page.id),
              })),
            total: pages.length,
            counts: countsOf(pages),
          } satisfies PagesPage
        }),
      )
    }

    const watch = (id: string): Stream.Stream<PageDetail, Refused> =>
      Stream.unwrap(
        Effect.gen(function* () {
          if ((yield* sources.held(id)) === null) return yield* notFound
          yield* sources.onScreen(id)
          return kept(
            Effect.gen(function* () {
              const held = yield* sources.held(id)
              if (held === null) return yield* notFound
              return {
                page: held.page,
                database: held.database,
                text: yield* sources.text(id),
                shown: shown.why(id),
                work: work.of(id),
                drift: drifts.of(id),
                unwatched: drifts.unwatched(id),
                locked: held.locked,
                failure: sources.failureOf(id),
              } satisfies PageDetail
            }),
          )
        }),
      )

    const open = Effect.fn("notion.Pages.open")(function* (id: string) {
      yield* sources.read(id).pipe(
        Effect.catch((refused) =>
          Effect.gen(function* () {
            // Notion says there is none; anything else, and what was read before is enough.
            if (whyUnread(id) === "missing" || (yield* sources.held(id)) === null) {
              return yield* refused
            }
          }),
        ),
      )
      yield* shown.open(id)
    })

    const close = Effect.fn("notion.Pages.close")(function* (id: string) {
      yield* shown.close(id)
    })

    const title = Effect.fn("notion.Pages.title")(function* (id: string) {
      const held = yield* sources.held(id)
      if (held !== null) return { title: held.page.title, icon: held.page.icon }
      const notion = yield* Effect.mapError(
        connection.current,
        ({ message }) => new Refused({ message }),
      )
      const page = yield* api
        .page(notion, id)
        .pipe(
          Effect.mapError(
            (error) =>
              new Refused({ message: connection.failedOf(error, notFound.message).message }),
          ),
        )
      return { title: page.title, icon: page.icon }
    })

    /** A page shown, as the copy holds it once read again. */
    const readShown = Effect.fnUntraced(function* (id: string) {
      const refused = yield* sources.read(id).pipe(
        Effect.as(null),
        Effect.catch((why) => Effect.succeed(why)),
      )
      const why = whyUnread(id)
      if (refused !== null && why !== "unreachable" && why !== "limited") return yield* refused
      const held = yield* sources.held(id)
      const text = yield* sources.text(id)
      if (held === null || text === null) return yield* refused ?? notFound
      return { held, text, fromCopy: refused !== null }
    })

    const read = Effect.fn("notion.Pages.read")(function* (
      id: string,
      options: { readonly transcript?: boolean } = {},
    ) {
      // The copy never holds the transcript of a meeting.
      if (shown.has(id) && options.transcript !== true) return yield* readShown(id)
      return { ...(yield* sources.live(id, options)), fromCopy: false }
    })

    return { list, watch, open, close, title, read }
  })
