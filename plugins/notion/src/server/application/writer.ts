import type { Text } from "@daive/sdk/contracts"
import { type Connection, PluginSettings } from "@daive/sdk/server"
import { Data, Effect, type Scope } from "effect"
import { NotionMessages as M } from "../../messages.ts"
import type { PropertyInfo, PropertyValue } from "../../shared/index.ts"
import type { NotionApi, NotionConnection } from "../adapters/rest.ts"
import type { Parent } from "../domain/writes.ts"
import type { Drifts } from "./drift.ts"
import type { Follows } from "./follows.ts"
import { readSettings } from "./settings.ts"
import type { Shown } from "./shown.ts"
import type { Sources } from "./sources.ts"

/**
 * The one door through which Daive writes to Notion: the only file that calls `api.write`, each
 * write sent once and never again, inside `sources.writing`. For each page, under a lock of its
 * own:
 *
 * 1. it may leave, read now and not when the card was shown: my note, when I chose a notes
 *    database and it goes there; anything else, when `allowWrites` is on and its page (or its
 *    parent) is shown, or its parent is a database I follow;
 * 2. for properties, the page is read again: a value that is no longer the one the card showed
 *    refuses the whole write, and so does a list Notion gave only a part of;
 * 3. the write is sent, once;
 * 4. without a sure answer: a new page is `unknown` at once; a change is looked for in the page,
 *    read again, and is done when it is there, `unknown` otherwise;
 * 5. `drifts.wrote`, so that Daive's own write is no drift, and the copy reads the page again.
 *
 * A write `requestOf` gives `null` for is refused, nothing sent. The answer may name no page (`id`
 * `null`: not sure) nor its address (`url` `null`: `addressOf(id)`). A heading to insert after is
 * found in the page read again: Notion takes its whole line (`## Decisions`). A title set is told
 * to `drifts.wrote` too.
 *
 * Whose text leaves is not its concern: Claude's is made inert before it gets here (`inertOf`),
 * mine leaves as I wrote it.
 */

/**
 * A write that did not go, or whose end is not known: in my words, and in English for a model,
 * which is told never to send it again as it is. Never Notion's message.
 */
export class WriteFailed extends Data.TaggedError("WriteFailed")<{
  readonly message: Text
  readonly reason: string
  /**
   * `refused`: nothing was written; `unreachable`: nothing left, Notion was not reached at all;
   * `unknown`: it may be there already.
   */
  readonly outcome: "refused" | "unreachable" | "unknown"
}> {}

/** One property to set: what it was when the card was shown, and what it becomes. */
export interface PropertyChange {
  readonly property: PropertyInfo
  readonly before: PropertyValue | null
  readonly after: PropertyValue
  /** `after` as Notion takes it (`writableOf`). */
  readonly sent: unknown
}

export interface NewPage {
  readonly parent: Parent
  readonly title: string
  /** By id, as Notion takes them; empty for a note. */
  readonly properties: Readonly<Record<string, unknown>>
  readonly text: string
  /** Nobody is notified: always, but when I asked Claude to notify someone. */
  readonly quiet: boolean
  /** `note`: mine, from `SendNote`: it goes without `allowWrites`, to my notes database alone. */
  readonly as: "note" | "page"
}

export interface Writer {
  /** `allowWrites`, now: read again each time, it may change while a card waits. */
  readonly allowed: Effect.Effect<boolean>
  /** Whether Claude may propose a write on the page `id` now; fails with why. */
  readonly mayWrite: (id: string) => Effect.Effect<void, WriteFailed>
  /** `edit_page`: the one place where `old` is becomes `new`. */
  readonly replace: (input: {
    readonly page: string
    readonly old: string
    readonly new: string
  }) => Effect.Effect<void, WriteFailed>
  /** `add_to_page`: at the end, or after the heading `after`. */
  readonly insert: (input: {
    readonly page: string
    readonly text: string
    readonly after: string | null
  }) => Effect.Effect<void, WriteFailed>
  readonly setProperties: (input: {
    readonly page: string
    readonly changes: ReadonlyArray<PropertyChange>
    readonly quiet: boolean
  }) => Effect.Effect<void, WriteFailed>
  readonly comment: (input: {
    readonly page: string
    readonly text: string
    readonly discussion: string | null
  }) => Effect.Effect<void, WriteFailed>
  readonly create: (
    page: NewPage,
  ) => Effect.Effect<{ readonly id: string; readonly url: string }, WriteFailed>
}

export const makeWriter = (_input: {
  readonly api: NotionApi
  readonly connection: Connection<NotionConnection>
  readonly follows: Follows
  readonly shown: Shown
  readonly sources: Sources
  readonly drifts: Drifts
}): Effect.Effect<Writer, never, PluginSettings | Scope.Scope> =>
  Effect.gen(function* () {
    const settings = yield* PluginSettings
    const refused = Effect.fail(
      new WriteFailed({
        message: M.text("write.failed"),
        reason: "Not implemented. Nothing was written. Do not retry.",
        outcome: "refused",
      }),
    )
    return {
      allowed: Effect.map(
        Effect.provideService(readSettings, PluginSettings, settings),
        (read) => read.allowWrites,
      ),
      mayWrite: () => refused,
      replace: () => refused,
      insert: () => refused,
      setProperties: () => refused,
      comment: () => refused,
      create: () => refused,
    }
  })
