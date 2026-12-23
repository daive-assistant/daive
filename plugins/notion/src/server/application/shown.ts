import { type FileTooNew, PluginFiles, Store } from "@daive/sdk/server"
import { Effect, Schema, type Scope, Stream } from "effect"
import type { ShownWhy } from "../../shared/index.ts"
import type { OpenedEntry } from "../domain/shown.ts"
import type { Follows } from "./follows.ts"
import type { Work } from "./work.ts"

/**
 * « Shown to Claude », kept in memory once (`domain/shown.ts` decides): the tools, the kind, the
 * writer and the drift all read it here, at once, so that a card's `when` can. Built from what I
 * follow, the rows the store holds of it, the pages I opened (`opened.json`) and the work on them;
 * built again on each change of one, and when an opened page's day ends.
 *
 * Only my gesture shows a page: `open` is called by the RPC `OpenPage` and by nothing else, and a
 * follow is saved by `SaveFollow` alone. No tool, no operation, no address in a text gets there.
 */

export const OPENED_FILE = "opened.json"

export const OpenedFile = Schema.Struct({
  version: Schema.Literal(1),
  items: Schema.Array(Schema.Struct({ page: Schema.String, at: Schema.Number })),
})
export type OpenedFile = typeof OpenedFile.Type

export const NOTHING_OPENED: OpenedFile = { version: 1, items: [] }

export interface Shown {
  /** Whether Claude may read the page `id` without asking, now. */
  readonly has: (id: string) => boolean
  /** Why it is shown, `null` when it is not. */
  readonly why: (id: string) => ShownWhy | null
  /** Every page shown now. */
  readonly ids: () => ReadonlySet<string>
  /**
   * The page a text of Claude's names: its id, its address, or the key of a page shown (in any
   * case); `null` when it names none. Naming a page never shows it: `has` tells.
   */
  readonly find: (text: string) => string | null
  /** The pages I opened that are still shown for it, latest opening first. */
  readonly opened: () => ReadonlyArray<OpenedEntry>
  /** My gesture: shown for a day from now. */
  readonly open: (id: string) => Effect.Effect<void>
  /** My gesture: no longer opened. A page I follow stays shown. */
  readonly close: (id: string) => Effect.Effect<void>
  /** At once, then after each change of the set or of what I opened. */
  readonly changes: Stream.Stream<void>
}

export const makeShown = (_input: {
  readonly follows: Follows
  readonly work: Work
}): Effect.Effect<Shown, FileTooNew, PluginFiles | Store | Scope.Scope> =>
  Effect.gen(function* () {
    const files = yield* PluginFiles
    yield* Store
    yield* files.file(OPENED_FILE, { schema: OpenedFile, version: 1, empty: NOTHING_OPENED })
    return {
      has: () => false,
      why: () => null,
      ids: () => new Set<string>(),
      find: () => null,
      opened: () => [],
      open: () => Effect.void,
      close: () => Effect.void,
      changes: Stream.concat(Stream.make(undefined), Stream.never),
    }
  })
