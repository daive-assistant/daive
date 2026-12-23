import type { Refused } from "@daive/sdk/contracts"
import { type Connection, PluginSettings, Store } from "@daive/sdk/server"
import { Effect, type Scope, Stream } from "effect"
import type {
  Account,
  DatabaseInfo,
  Follow,
  FollowState,
  NotionPage,
  PageText,
  Person,
  ReadFailure,
} from "../../shared/index.ts"
import type { NotionApi, NotionConnection } from "../adapters/rest.ts"
import type { Drifts } from "./drift.ts"
import type { Follows } from "./follows.ts"
import type { Shown } from "./shown.ts"
import type { Work } from "./work.ts"

/**
 * The copy of Notion in the store, and who reads it: the source `followed`, one instance per
 * followed database, and the source `opened`, one per page followed alone, opened, watched or kept
 * by a space. It opens and closes them as those change, reads who the token is, and gives what the
 * copy holds. It shows nothing to Claude and tells nobody: it hands each page it read again to
 * `drifts.seen`.
 *
 * - `followed`: the whole list first, when asked and every hour (the view and the shape of the
 *   database read again with it, one database at a time), else what changed since the last read
 *   minus two minutes; `ROWS_AT_MOST` rows, latest edit first.
 * - `opened`: the page, its text and its comments, each time: every minute while it is on screen
 *   or watched, every hour otherwise; `OPENED_AT_MOST` at most, those followed or watched kept
 *   first, then the latest opened.
 * - another account's token empties the store, never what I follow.
 *
 * The key of a `followed` instance is `Follow.id`, and it is opened again as soon as
 * `follows.changes` tells, so that the store drops the rows of the view before. `api.page` gives
 * every property: only those of `propertiesOf` are kept, or `opened` and `followed` would write two
 * different rows of one page.
 */

/** Which account a token is, as `follows.json` keeps it: no name. */
export const accountIdOf = (account: Account): string =>
  `${account.workspace.id}/${account.user.id}`

/** A page of the copy, as what I follow shows it: the entity of the kind `notion.page`. */
export interface HeldPage {
  readonly page: NotionPage
  /** The followed thing it is shown by, the first when there are several; `null`: only opened. */
  readonly follow: Follow | null
  /** The source it is a row of, for the names of its properties; `null` for a page alone. */
  readonly database: DatabaseInfo | null
  /** Nobody may edit it in Notion; the API still can. */
  readonly locked: boolean
}

export interface Sources {
  /** Who the token is; `null` until Notion said it. */
  readonly account: () => Account | null
  /** Why nothing at all can be read now (the token, the vault, the network); `null` otherwise. */
  readonly failure: () => ReadFailure | null
  /** What I follow, in order, and how each reads. */
  readonly states: Effect.Effect<ReadonlyArray<FollowState>>
  /** A page the copy holds; `null` when it does not. Whether it is shown is `shown`'s to say. */
  readonly held: (id: string) => Effect.Effect<HeldPage | null>
  /** Its text as last read; `null` when it never was. */
  readonly text: (id: string) => Effect.Effect<PageText | null>
  /** Why its last read failed; `null` when it did not. */
  readonly failureOf: (id: string) => ReadFailure | null
  /** The rows of a followed database, latest edit first, as that follow shows them. */
  readonly rows: (follow: string) => Effect.Effect<ReadonlyArray<HeldPage>>
  /** A source the copy holds. */
  readonly database: (source: string) => Effect.Effect<DatabaseInfo | null>
  /** Everyone the copy names (in a property, a comment), and me, those without a name left out. */
  readonly people: Effect.Effect<ReadonlyArray<Person>>
  /**
   * What the catalog holds: of each followed database, the rows not done and those opened, 500 at
   * most, latest edit first; the pages followed alone or opened; what a space follows of those. At
   * once, then on every change.
   */
  readonly published: Stream.Stream<ReadonlyArray<HeldPage>>
  /**
   * Reads the page `id` now, its text and its comments, and keeps it read as `opened` says. Only
   * for a page that is shown or that I am opening: anything else is read by `pages.read`, which
   * keeps nothing. Refused with why when Notion does not give it.
   */
  readonly read: (id: string) => Effect.Effect<void, Refused>
  /** The page is on screen until the scope closes: read every minute meanwhile. */
  readonly onScreen: (id: string) => Effect.Effect<void, never, Scope.Scope>
  /** The pages a space follows: kept read for as long as it does, and never shown by it. */
  readonly keep: (ids: ReadonlyArray<string>) => Effect.Effect<void>
  /** Runs `write`, Daive's own write to the page `id`: what it changes is not news. */
  readonly writing: <A, E, R>(id: string, write: Effect.Effect<A, E, R>) => Effect.Effect<A, E, R>
  /** At once, then after each change of the copy, of a read's end or of the account. */
  readonly changes: Stream.Stream<void>
}

export const makeSources = (_input: {
  readonly api: NotionApi
  readonly connection: Connection<NotionConnection>
  readonly follows: Follows
  readonly shown: Shown
  readonly work: Work
  readonly drifts: Drifts
}): Effect.Effect<Sources, never, Store | PluginSettings | Scope.Scope> =>
  Effect.gen(function* () {
    yield* Store
    yield* PluginSettings
    return {
      account: () => null,
      failure: () => null,
      states: Effect.succeed([]),
      held: () => Effect.succeed(null),
      text: () => Effect.succeed(null),
      failureOf: () => null,
      rows: () => Effect.succeed([]),
      database: () => Effect.succeed(null),
      people: Effect.succeed([]),
      published: Stream.concat(Stream.make([]), Stream.never),
      read: () => Effect.void,
      onScreen: () => Effect.void,
      keep: () => Effect.void,
      writing: (_id, write) => write,
      changes: Stream.concat(Stream.make(undefined), Stream.never),
    }
  })
