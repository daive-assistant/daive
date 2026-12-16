import { Context, type Effect } from "effect"
import type { DaiveEvent, EntityRef, EventData } from "../contracts/index.ts"

/** Something that happened to one entity of the plugin's store. */
export interface JournalEntry {
  /**
   * The event, as the plugin declared it in `events` (`merge_request.pipelineFailed`): one whose
   * declaration names the kind of `entity`.
   */
  readonly name: string
  /** What it happened to (`entityRefOf`): a row of a kind of the plugin's own store. */
  readonly entity: EntityRef
  /** Its fields, as its declaration names them: references and states, never text someone wrote. */
  readonly data?: EventData | undefined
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
     * Records the entry, and says whether it did: `false` when the same event with the same key
     * is already recorded, so that what tells it (a notification) is done once. One the events
     * refuse (an event the plugin did not declare, another kind of entity than its declaration
     * names, fields that do not follow it) is a bug of the plugin: it is logged, nothing is
     * recorded, and it says `false`.
     */
    readonly append: (entry: JournalEntry) => Effect.Effect<boolean>
    /** What happened to `entity`, the newest first, `limit` at most (100 without it). */
    readonly of: (
      entity: EntityRef,
      options?: { readonly limit?: number },
    ) => Effect.Effect<ReadonlyArray<DaiveEvent>>
  }
>()("@daive/sdk/server/Journal") {}
