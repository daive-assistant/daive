import {
  type FileTooNew,
  Journal,
  Notifications,
  PluginContext,
  PluginFiles,
  Store,
} from "@daive/sdk/server"
import { Effect, Schema, type Scope, Stream } from "effect"
import { Drift } from "../../shared/index.ts"
import type { OwnWrite, PageSnapshot } from "../domain/drift.ts"
import type { Follows } from "./follows.ts"
import type { Shown } from "./shown.ts"
import type { Work } from "./work.ts"

/**
 * « Changed since Claude read it »: what was given of each page to a session (`reads/<page>.json`
 * of the plugin's data), the pages watched for it, and what changed in them until I react. It asks
 * nothing of Notion: it is told by who reads (`sources.ts`), who gives a text to a session
 * (`tools.ts`, `kind.ts`) and who writes (`writer.ts`). A first change records one event
 * (`changedUnderWork`) and tells me once; the next ones only bring it up to date.
 */

/**
 * The file of what was given of the page `id`. A sandbox's seed writes one once the plugin runs:
 * it is looked for again then, as `follows.ts` does with its own.
 */
export const readsFile = (id: string): string => `reads/${id}.json`

export const GivenFile = Schema.Struct({
  version: Schema.Literal(1),
  page: Schema.String,
  /** What the sessions know of it: the start every change is told from. */
  title: Schema.String,
  status: Schema.NullOr(Schema.String),
  text: Schema.String,
  /** When it was last given to one, epoch milliseconds: the latest are watched first. */
  at: Schema.Number,
  /** The sessions it was given to, latest first. */
  sessions: Schema.Array(Schema.String),
  /**
   * Given through the field `text`, for a run whose session is not known yet: the sessions of the
   * runs on the page join as they open.
   */
  toRun: Schema.Boolean,
  /** What changed, until I react. */
  drift: Schema.NullOr(Drift),
})
export type GivenFile = typeof GivenFile.Type

export interface Drifts {
  /**
   * The page `id` was given to a session as `snapshot`: watched from now on, its start that text.
   * `session` `null`: through the field `text`, for the run that is starting. Nothing is kept of a
   * page that is not shown: one read with a card is not watched.
   */
  readonly given: (input: {
    readonly page: string
    readonly snapshot: PageSnapshot
    readonly session: string | null
  }) => Effect.Effect<void>
  /** The pages to read every minute: those last given to a session under way, `WATCHED_AT_MOST` at most. */
  readonly watched: () => ReadonlySet<string>
  /** Given to a session under way, but past the most: the page says that a change is not told. */
  readonly unwatched: (id: string) => boolean
  /** The page `id` was read again from Notion, and is `snapshot` now. */
  readonly seen: (id: string, snapshot: PageSnapshot) => Effect.Effect<void>
  /** Daive wrote it: the start becomes what the page should be after that. */
  readonly wrote: (id: string, write: OwnWrite) => Effect.Effect<void>
  /** I reacted: the start becomes the page as it was last seen. */
  readonly dismiss: (id: string) => Effect.Effect<void>
  /** What changed in it since a session read it; `null`: nothing, or I reacted. */
  readonly of: (id: string) => Drift | null
  /** The pages that changed, latest first. */
  readonly drifted: () => ReadonlyArray<string>
  /** At once, then after each change of the pages watched or of what changed in them. */
  readonly changes: Stream.Stream<void>
}

export const makeDrifts = (_input: {
  readonly follows: Follows
  readonly shown: Shown
  readonly work: Work
}): Effect.Effect<
  Drifts,
  FileTooNew,
  PluginFiles | PluginContext | Store | Journal | Notifications | Scope.Scope
> =>
  Effect.gen(function* () {
    yield* PluginFiles
    yield* PluginContext
    yield* Store
    yield* Journal
    yield* Notifications
    return {
      given: () => Effect.void,
      watched: () => new Set<string>(),
      unwatched: () => false,
      seen: () => Effect.void,
      wrote: () => Effect.void,
      dismiss: () => Effect.void,
      of: () => null,
      drifted: () => [],
      changes: Stream.concat(Stream.make(undefined), Stream.never),
    }
  })
