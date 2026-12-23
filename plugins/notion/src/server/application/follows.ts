import { Refused } from "@daive/sdk/contracts"
import { type Connection, type FileTooNew, PluginFiles } from "@daive/sdk/server"
import { Effect, Schema, type Scope, Stream } from "effect"
import { NotionMessages as M } from "../../messages.ts"
import { Follow, type FollowedDatabase, type FollowInput, type Looked } from "../../shared/index.ts"
import type { NotionApi, NotionConnection } from "../adapters/rest.ts"

/**
 * What I follow, kept in `follows.json` of the plugin's data: on this machine alone, never in git.
 * It knows what I chose; whether it can still be read is `sources.ts`'s to say. Everything but
 * `look` and `save` answers from memory.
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

export const makeFollows = (_input: {
  readonly api: NotionApi
  readonly connection: Connection<NotionConnection>
}): Effect.Effect<Follows, FileTooNew, PluginFiles | Scope.Scope> =>
  Effect.gen(function* () {
    const files = yield* PluginFiles
    yield* files.file(FOLLOWS_FILE, { schema: FollowsFile, version: 1, empty: NO_FOLLOWS })
    const refused = Effect.fail(new Refused({ message: M.text("state.unreadable") }))
    return {
      all: () => [],
      byId: () => null,
      notes: () => null,
      account: () => null,
      changes: Stream.concat(Stream.make(undefined), Stream.never),
      look: () => refused,
      save: () => refused,
      remove: () => refused,
      setAccount: () => Effect.void,
    }
  })
