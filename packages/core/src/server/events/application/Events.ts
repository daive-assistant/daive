import { join } from "node:path"
import {
  DaiveEvent,
  type Dispatched,
  type EntityRef,
  type EventCursor,
  type EventData,
  type EventFilter,
  type EventKind,
  type EventScope,
  type EventSource,
  type EventsView,
  Refused,
  type Trust,
  viewOf,
} from "@daive/sdk/contracts"
import {
  Clock,
  Context,
  Effect,
  FileSystem,
  Layer,
  PubSub,
  Schedule,
  Schema,
  Semaphore,
  Stream,
  SubscriptionRef,
} from "effect"
import { Home, Redactor } from "../../platform/index.ts"
import {
  atOfEventId,
  dayOf,
  dayOfFile,
  duplicateIn,
  EVENTS_FOLDER,
  eventIdOf,
  eventKeyOf,
  eventsAbout,
  eventsAfter,
  firstKeptDay,
  HELD_MAX,
  isKept,
  type KeyIndex,
  keptKeys,
  keyIndexOf,
  kindRefusal,
  namespaceRefusal,
  nextEventAt,
  refusalOf,
  scrubValue,
  startOfFileDay,
  withEvent,
} from "../domain/events.ts"
import { EventKinds } from "./EventKinds.ts"

/**
 * What dispatching is given: the owner and the rest of the source are set by who dispatches, and
 * so are the entity and the scope (the core's, never the data's).
 */
export interface NewEvent {
  readonly name: string
  readonly data: EventData
  readonly source: EventSource
  readonly trust: Trust
  readonly key?: string | undefined
  readonly entity?: EntityRef | undefined
  readonly scope?: EventScope | undefined
}

const encoder = new TextEncoder()
const decoder = new TextDecoder()
const encodeLine = Schema.encodeSync(Schema.fromJsonString(DaiveEvent))
const decodeLine = Schema.decodeUnknownOption(Schema.fromJsonString(DaiveEvent))

/** The events of a day's file; a broken line is skipped. */
const eventsOf = (bytes: Uint8Array): ReadonlyArray<DaiveEvent> =>
  decoder
    .decode(bytes)
    .split("\n")
    .flatMap((line) => {
      if (line.trim() === "") return []
      const event = decodeLine(line)
      return event._tag === "Some" ? [event.value] : []
    })

/** `source` with the texts it shows scrubbed: its label and its route. */
const scrubbedSource = (source: EventSource, scrub: (text: string) => string): EventSource => ({
  ...source,
  ...(source.label === undefined ? {} : { label: scrub(source.label) }),
  ...(source.href === undefined ? {} : { href: scrub(source.href) }),
})

/**
 * The events: recorded by their owners (the plugins through the `Events` and `Journal` facets,
 * anyone for the custom ones), kept 30 days in a daily JSONL file of the home (`events/`), the
 * newest held in memory. A declared kind's data and entity are checked against it; an undeclared
 * name is refused, unless it is a custom one, recorded untyped. Their strings are scrubbed of every
 * secret before they are checked and kept. An event with a key is dispatched once while it is kept:
 * the next one of the same name and key is said to be a duplicate and kept nowhere, however many
 * events came in between (the keys of every kept day are held, not only the events in memory).
 * Each event has its own moment, in the order they were recorded (`nextEventAt`), so that a cursor
 * by moment drops none.
 */
export class Events extends Context.Service<
  Events,
  {
    readonly dispatch: (event: NewEvent) => Effect.Effect<Dispatched, Refused>
    /** The events that pass `filter`, newest first, and every name kept. */
    readonly view: (filter: EventFilter) => Effect.Effect<EventsView>
    /**
     * The events about `entity`, newest first, `limit` at most: as many as asked, since what reads
     * them is no page (`EVENT_LIMITS.page`).
     */
    readonly about: (entity: EntityRef, limit: number) => Effect.Effect<ReadonlyArray<DaiveEvent>>
    /** `view`, then again on each new event. */
    readonly watch: (filter: EventFilter) => Stream.Stream<EventsView>
    /**
     * Every event dispatched after `from` (all those kept without it), oldest first, then each new
     * one as it is dispatched: what a listener reads from where it stopped (`cursorOf`).
     */
    readonly follow: (from: EventCursor | null) => Stream.Stream<DaiveEvent>
    /**
     * The event `id`, while it is kept (30 days): from memory, else from its day's file (an event
     * of a busy day may have left the memory long before it leaves the disk); `undefined` once it
     * is not kept, or never was.
     */
    readonly get: (id: string) => Effect.Effect<DaiveEvent | undefined>
    /**
     * Every event named one of `names` dispatched from `from` on, oldest first, read from the
     * files of the days kept (the memory holds only the newest `HELD_MAX`): a line of another
     * name is passed over before it is decoded. `keptFrom`: where the days kept on this machine
     * start (the first moment of the oldest day's file, now when there is none), later than
     * `from` when fewer days are kept than asked.
     */
    readonly since: (
      from: number,
      names: ReadonlyArray<string>,
    ) => Effect.Effect<{ readonly events: ReadonlyArray<DaiveEvent>; readonly keptFrom: number }>
  }
>()("@daive/core/server/events/Events") {
  static readonly layer = Layer.effect(
    Events,
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const redactor = yield* Redactor
      const kinds = yield* EventKinds
      const folder = yield* (yield* Home).folder(EVENTS_FOLDER)
      const writing = yield* Semaphore.make(1)
      const appended = yield* PubSub.unbounded<DaiveEvent>()
      const fileOf = (day: string) => join(folder, `${day}.jsonl`)

      const days = Effect.map(
        Effect.orElseSucceed(fs.readDirectory(folder), () => []),
        (names) => names.flatMap((name) => dayOfFile(name) ?? []).sort(),
      )

      /** Removes the files of the days no longer kept. */
      const prune = Effect.gen(function* () {
        const first = firstKeptDay(yield* Clock.currentTimeMillis)
        for (const day of yield* days) {
          if (day < first) yield* Effect.ignore(fs.remove(fileOf(day)))
        }
      })

      yield* prune
      const now = yield* Clock.currentTimeMillis
      const loaded: Array<DaiveEvent> = []
      for (const day of yield* days) {
        const bytes = yield* Effect.orElseSucceed(fs.readFile(fileOf(day)), () => new Uint8Array())
        loaded.push(...eventsOf(bytes).filter((event) => isKept(event, now)))
      }
      loaded.sort((a, b) => a.at - b.at)
      const held = yield* SubscriptionRef.make<ReadonlyArray<DaiveEvent>>(
        loaded.slice(Math.max(0, loaded.length - HELD_MAX)),
      )
      // The keys of every kept day, beyond what memory holds: a duplicate is one while it is kept.
      // Changed under `writing` only, as the moment of the last event.
      let keys: KeyIndex = keyIndexOf(loaded)
      let lastAt = loaded.at(-1)?.at ?? 0

      // What is no longer kept leaves the memory and the disk, once an hour.
      yield* Effect.gen(function* () {
        const at = yield* Clock.currentTimeMillis
        yield* SubscriptionRef.update(held, (events) =>
          events.every((event) => isKept(event, at))
            ? events
            : events.filter((event) => isKept(event, at)),
        )
        yield* writing.withPermits(1)(Effect.sync(() => (keys = keptKeys(keys, at))))
        yield* prune
      }).pipe(Effect.repeat(Schedule.spaced("1 hour")), Effect.delay("1 hour"), Effect.forkScoped)

      /** `input` as it would be kept, its secrets scrubbed, or why it would not be. */
      const accepted = (
        input: NewEvent,
      ): Effect.Effect<
        {
          readonly data: EventData
          readonly key: string | undefined
          readonly source: EventSource
          readonly kind: EventKind | null
        },
        Refused
      > =>
        Effect.gen(function* () {
          const scrub = yield* redactor.scrubber
          const data = scrubValue(input.data, scrub) as EventData
          const key = input.key === undefined || input.key === "" ? undefined : scrub(input.key)
          const refusal =
            refusalOf({ name: input.name, data, key }) ??
            namespaceRefusal(input.name, input.source.owner)
          if (refusal !== null) return yield* new Refused({ message: refusal })
          const kind = yield* kinds.find(input.name)
          const wrong = kindRefusal(input.name, kind, data, input.entity)
          if (wrong !== null) return yield* new Refused(wrong)
          return { data, key, source: scrubbedSource(input.source, scrub), kind }
        })

      /** The event `id` while it is kept: from memory, else from its day's file. */
      const lookUp = (id: string) =>
        Effect.gen(function* () {
          const inMemory = (yield* SubscriptionRef.get(held)).findLast((event) => event.id === id)
          if (inMemory !== undefined) return inMemory
          const at = atOfEventId(id)
          const now = yield* Clock.currentTimeMillis
          if (at === null || dayOf(at) < firstKeptDay(now)) return undefined
          const bytes = yield* Effect.orElseSucceed(fs.readFile(fileOf(dayOf(at))), () => undefined)
          if (bytes === undefined) return undefined
          const found = eventsOf(bytes).find((event) => event.id === id)
          return found === undefined || !isKept(found, now) ? undefined : found
        })

      const get = Effect.fn("events.Events.get")(function* (id: string) {
        return yield* lookUp(id)
      })

      const dispatch = Effect.fn("events.Events.dispatch")(function* (input: NewEvent) {
        const { data, key, source, kind } = yield* accepted(input)
        return yield* writing.withPermits(1)(
          Effect.gen(function* () {
            const same = duplicateIn(keys, input.name, key)
            const known = same === undefined ? undefined : yield* lookUp(same.id)
            if (known !== undefined) return { event: known, duplicate: true }
            const at = nextEventAt(yield* Clock.currentTimeMillis, lastAt)
            lastAt = at
            const event: DaiveEvent = {
              id: eventIdOf(at, crypto.randomUUID()),
              name: input.name,
              at,
              source,
              data,
              trust: input.trust,
              ...(key === undefined ? {} : { key }),
              ...(input.entity === undefined ? {} : { entity: input.entity }),
              ...(input.scope === undefined ? {} : { scope: input.scope }),
              ...(kind === null ? {} : { kindVersion: kind.version }),
            }
            yield* fs
              .writeFile(fileOf(dayOf(at)), encoder.encode(`${encodeLine(event)}\n`), {
                flag: "a",
              })
              .pipe(
                Effect.catch((error) =>
                  Effect.logError("An event could not be written", error.reason._tag),
                ),
              )
            if (key !== undefined) {
              keys.set(eventKeyOf(input.name, key), { id: event.id, at })
            }
            yield* SubscriptionRef.update(held, (events) => withEvent(events, event))
            yield* PubSub.publish(appended, event)
            return { event, duplicate: false }
          }),
        )
      })

      const view = Effect.fn("events.Events.view")(function* (filter: EventFilter) {
        return viewOf(yield* SubscriptionRef.get(held), filter)
      })

      const about = Effect.fn("events.Events.about")(function* (entity: EntityRef, limit: number) {
        return eventsAbout(yield* SubscriptionRef.get(held), entity, limit)
      })

      const watch = (filter: EventFilter) =>
        SubscriptionRef.changes(held).pipe(Stream.map((events) => viewOf(events, filter)))

      const follow = (from: EventCursor | null) =>
        Stream.unwrap(
          Effect.gen(function* () {
            // Subscribed before reading: an event dispatched in between comes once, by its id.
            const live = yield* PubSub.subscribe(appended)
            const past = eventsAfter(yield* SubscriptionRef.get(held), from)
            const seen = new Set(past.map((event) => event.id))
            return Stream.concat(
              Stream.fromIterable(past),
              Stream.fromSubscription(live).pipe(Stream.filter((event) => !seen.has(event.id))),
            )
          }),
        )

      const since = Effect.fn("events.Events.since")(function* (
        from: number,
        names: ReadonlyArray<string>,
      ) {
        const now = yield* Clock.currentTimeMillis
        const all = yield* days
        const oldest = all[0]
        const keptFrom = oldest === undefined ? now : startOfFileDay(oldest)
        const wanted = new Set(names)
        // The name as a line writes it: a line that has none of them is not decoded.
        const marks = names.map((name) => `"name":${JSON.stringify(name)}`)
        const found: Array<DaiveEvent> = []
        if (wanted.size === 0) return { events: found, keptFrom }
        const first = dayOf(from)
        for (const day of all) {
          if (day < first) continue
          const bytes = yield* Effect.orElseSucceed(fs.readFile(fileOf(day)), () => undefined)
          if (bytes === undefined) continue
          for (const line of decoder.decode(bytes).split("\n")) {
            if (!marks.some((mark) => line.includes(mark))) continue
            const event = decodeLine(line)
            if (event._tag === "None") continue
            const one = event.value
            if (wanted.has(one.name) && one.at >= from && isKept(one, now)) found.push(one)
          }
        }
        found.sort((a, b) => a.at - b.at)
        return { events: found, keptFrom }
      })

      return Events.of({ dispatch, view, about, watch, follow, get, since })
    }),
  )
}
