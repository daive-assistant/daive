import { Context, type Effect, type Stream } from "effect"
import type {
  DaiveEvent,
  Dispatched,
  EntityRef,
  EventCursor,
  EventData,
  EventFilter,
  EventKind,
  EventSource,
  EventsView,
  Refused,
  Trust,
} from "../contracts/index.ts"

/** What a plugin dispatches: its source's owner is its id, set by the core. */
export interface NewPluginEvent {
  /**
   * Its full name, as everyone reads it: one of the plugin's own events (`<plugin>.<name>`,
   * declared in `events`), or a custom one (`customEventName`) recorded for the person.
   */
  readonly name: string
  /**
   * A JSON object, 8 KiB at most, checked against the kind's fields when the kind is declared;
   * its strings are scrubbed of every secret.
   */
  readonly data: EventData
  /** What it happened to, when its kind names a kind of entity. */
  readonly entity?: EntityRef | undefined
  /** What dispatched it among the plugin's things, its name for people, its page, its session. */
  readonly source?: Omit<EventSource, "owner"> | undefined
  /** Who wrote its data: `own` without it. */
  readonly trust?: Trust | undefined
  /** What names the occurrence: an event of the same name and key is dispatched once. */
  readonly key?: string | undefined
}

/**
 * The events, as a plugin dispatches and listens to them: what happened, named, with its data,
 * kept 30 days. Any plugin listens to every event, which is why names are whole here; it records
 * its own (declared in its `events`) and custom ones only, under its own id. For what happened to
 * a row of its store, `Journal` is shorter.
 */
export class Events extends Context.Service<
  Events,
  {
    /**
     * Dispatches an event, or gives the one of the same name and key dispatched before
     * (`duplicate`). Refused with a sentence when its name, data or key do not fit, when it is
     * another owner's, when it is not declared (a custom one need not be), or when its data does
     * not follow its kind (with the issue).
     */
    readonly dispatch: (event: NewPluginEvent) => Effect.Effect<Dispatched, Refused>
    /** The events kept that pass `filter`, newest first, and every name kept. */
    readonly view: (filter: EventFilter) => Effect.Effect<EventsView>
    /** Every event dispatched after `from` (all those kept without it), then each new one. */
    readonly follow: (from: EventCursor | null) => Stream.Stream<DaiveEvent>
    /** Every kind of event declared, now, then on every change. */
    readonly kinds: Stream.Stream<ReadonlyArray<EventKind>>
  }
>()("@daive/sdk/server/Events") {}
