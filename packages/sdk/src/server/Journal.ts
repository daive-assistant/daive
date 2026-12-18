import { Context, type Effect } from "effect"
import type { DaiveEvent, EntityRef } from "../contracts/index.ts"
import type { EntityEventRef } from "../plugin/index.ts"
import type { RowId } from "./Store.ts"

/** Something that happened to one row of the plugin's store, as `Journal.append` records it. */
export interface JournalEntry<D> {
  /** The row it happened to, of the kind its event's group names. */
  readonly id: RowId
  /** Its fields, as its event declares them: references and states, never text someone wrote. */
  readonly data: D
  /**
   * What names the occurrence: the same event with the same key is recorded once while it is kept
   * (30 days). Two parts of a plugin that may see the same happening give it the same key, so that
   * it is told once (`append` says which one recorded it); a key that names the event alone
   * (`<id>:closed`) drops every later occurrence, so it names what makes this one (`<id>:closed:
   * <when>`).
   */
  readonly key?: string | undefined
}

/**
 * What happened to the entities of the plugin's store, as it records it: each entry is an event
 * (`Events`), dispatched under the plugin's id with the data as its own, which everyone reads and
 * follows.
 */
export class Journal extends Context.Service<
  Journal,
  {
    /**
     * Records `event` (one of the handle's, in the group of a kind of its store:
     * `Plugin.events.merge_request.ready`) about the row `entry.id`, and says whether it did:
     * `false` when the same event with the same key is already recorded, so that what tells it (a
     * notification) is done once. One the events refuse (an event the plugin did not declare,
     * another's, fields that do not follow it) is a bug of the plugin: it is logged, nothing is
     * recorded, and it says `false`.
     */
    readonly append: <D>(
      event: EntityEventRef<D>,
      entry: JournalEntry<NoInfer<D>>,
    ) => Effect.Effect<boolean>
    /** What happened to `entity`, the newest first, `limit` at most (100 without it). */
    readonly of: (
      entity: EntityRef,
      options?: { readonly limit?: number },
    ) => Effect.Effect<ReadonlyArray<DaiveEvent>>
  }
>()("@daive/sdk/server/Journal") {}
