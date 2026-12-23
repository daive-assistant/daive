import { Schema } from "effect"
import { EntityRef, entityKindOf } from "../store/Entity.ts"
import { FieldAbout, FieldShape, RecordFieldType } from "../values/FieldType.ts"
import { Text } from "../values/Text.ts"
import { Trust } from "../values/Trust.ts"
import { Value } from "../values/Value.ts"

/**
 * An event: something that happened, named and dispatched once, that anything in Daive may listen
 * to (a page, another plugin). Its name says what happened (`forge.merge_request.pipelineFailed`),
 * its data what it is about, its source who dispatched it. Kept 30 days, then gone.
 *
 * Every event is recorded by its owner only: a plugin its own namespace `<plugin>.*`, and anything
 * acting for the person `custom.*`. A kind of event is declared in advance (`EventKind`), by its
 * plugin, or by me for a custom one (`CustomEventDocument`): its data is checked against it when it
 * is recorded. A custom event nobody declares, which a plugin alone may record, is untyped. An
 * event carries data someone wrote, said by its `trust`.
 */

/**
 * The name of an event: segments of letters, digits, `_` or `-`, joined by `.`, the first starting
 * with a lower-case letter; camelCase is allowed (`forge.merge_request.pipelineFailed`,
 * `custom.buildFinished`). At most 100 characters.
 */
export const EVENT_NAME_PATTERN = /^[a-z][a-zA-Z0-9_-]*(\.[a-zA-Z0-9][a-zA-Z0-9_-]*)*$/

/** The owner of the custom events: the person, whoever records them for them. */
export const CUSTOM_OWNER = "custom"

/** The namespace of the events someone acting for the person records. */
export const CUSTOM_EVENT_PREFIX = `${CUSTOM_OWNER}.`

/** The owner an event's name says, its first segment: a plugin's id, `core`, or `custom`. */
export const eventOwnerOf = (name: string): string => {
  const dot = name.indexOf(".")
  return dot === -1 ? name : name.slice(0, dot)
}

/** `name` in the custom namespace: `build.finished` → `custom.build.finished`. */
export const customEventName = (name: string): string =>
  name.startsWith(CUSTOM_EVENT_PREFIX) ? name : `${CUSTOM_EVENT_PREFIX}${name}`

export const EVENT_LIMITS = {
  /** Characters of a name. */
  name: 100,
  /** Bytes of its data, as JSON. */
  dataBytes: 8_192,
  /** Characters of its key. */
  key: 500,
  /** Days an event is kept. */
  keptDays: 30,
  /** Events a page or a listener reads at most at once. */
  page: 500,
} as const

/** Whether `name` is the name of an event. */
export const isEventName = (name: string): boolean =>
  name.length <= EVENT_LIMITS.name && EVENT_NAME_PATTERN.test(name)

export const EventName = Schema.String.check(
  Schema.makeFilter((name: string) => isEventName(name) || "not an event name"),
)

/**
 * Who dispatched an event: the plugin (or `core`), and within it what did (`ref`, a key of the
 * plugin's own, such as `view:v3`), its name for people then (`label`, a reference, never text
 * someone else wrote) and its page (`href`). The session whose tool dispatched it, when one did.
 */
export const EventSource = Schema.Struct({
  /** The plugin's id, or `core`. */
  owner: Schema.String,
  ref: Schema.optionalKey(Schema.String),
  label: Schema.optionalKey(Schema.String),
  /** A route of the app. */
  href: Schema.optionalKey(Schema.String),
  session: Schema.optionalKey(Schema.String),
})
export type EventSource = typeof EventSource.Type

/** The data of an event: a JSON object, `EVENT_LIMITS.dataBytes` at most. */
export const EventData = Schema.Record(Schema.String, Value)
export type EventData = typeof EventData.Type

/**
 * Where an event happened, as the core stamps it from who recorded it, never from its data: the
 * run (and the top run of its tree) and the session it came from. `cause` and `depth` are those of
 * the chain of reactions that led to it, set once something reacts to events.
 */
export const EventScope = Schema.Struct({
  run: Schema.optionalKey(Schema.String),
  root: Schema.optionalKey(Schema.String),
  session: Schema.optionalKey(Schema.String),
  /** The id of the event whose reaction recorded this one. */
  cause: Schema.optionalKey(Schema.String),
  /** How many reactions led to it: 0 or absent for what happened outside any reaction. */
  depth: Schema.optionalKey(Schema.Number),
  /**
   * Daive itself made it happen: its own write, read back from the service. Recorded, but no
   * news: no notice is sent about it.
   */
  byDaive: Schema.optionalKey(Schema.Literal(true)),
  /** It happened in a dry run (`Grant.shadow`), or its body made it happen: no rule fires on it. */
  shadow: Schema.optionalKey(Schema.Literal(true)),
})
export type EventScope = typeof EventScope.Type

/** An event, as it is kept and read (see the header of this file). */
export const DaiveEvent = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  /** When it was dispatched, epoch milliseconds. */
  at: Schema.Number,
  source: EventSource,
  data: EventData,
  /**
   * Who wrote its data: `own` (the person, Daive), `team`, or `outside` (a session that read text
   * from outside dispatched it). Given to a model, data that is not `own` is fenced as untrusted.
   */
  trust: Trust,
  /**
   * What names the occurrence (the id of the pipeline that failed): an event of the same name and
   * key is dispatched once, the next ones are said to be duplicates.
   */
  key: Schema.optionalKey(Schema.String),
  /** What it happened to, when its kind names a kind of entity. */
  entity: Schema.optionalKey(EntityRef),
  scope: Schema.optionalKey(EventScope),
  /** The version of its kind it was checked against; absent for an undeclared custom event. */
  kindVersion: Schema.optionalKey(Schema.Number),
})
export type DaiveEvent = typeof DaiveEvent.Type

/** Where a listener stopped: the last event it read. */
export const EventCursor = Schema.Struct({ at: Schema.Number, id: Schema.String })
export type EventCursor = typeof EventCursor.Type

/** The cursor just after `event`. */
export const cursorOf = (event: DaiveEvent): EventCursor => ({ at: event.at, id: event.id })

/**
 * What the data of a kind of event is: named fields, those in `required` always there, and in words
 * what each is (`about`). A plugin's are a scalar or a list of one each (`EventDeclaration`); those
 * of an event of mine are of any type.
 */
export const EventDataType = Schema.Struct({
  record: Schema.Record(Schema.String, FieldShape),
  required: Schema.optionalKey(Schema.Array(Schema.String)),
  about: Schema.optionalKey(Schema.Record(Schema.String, FieldAbout)),
})
export type EventDataType = typeof EventDataType.Type

/**
 * A kind of event, declared in advance by its owner: its full name, what it is for people
 * (`label`) and for Claude (`description`, English), the fields of its data, and the kind of
 * entity it happens to, if any. A published kind only gains optional fields; `version` counts them.
 */
export const EventKind = Schema.Struct({
  name: Schema.String,
  /** A plugin's id, `core`, or `custom`: the first segment of `name`. */
  owner: Schema.String,
  label: Text,
  description: Schema.String,
  data: EventDataType,
  /** The kind of entity it happens to, whole (`forge.merge_request`), when it happens to one. */
  entity: Schema.optionalKey(Schema.String),
  /**
   * The fields of its data that hold the id of an entity, by name, with its kind, whole: where a
   * page shows such a value, it can say the target it names (`#incidents`).
   */
  ids: Schema.optionalKey(Schema.Record(Schema.String, Schema.String)),
  version: Schema.Number,
})
export type EventKind = typeof EventKind.Type

/**
 * A kind of event a plugin declares in `defineServerPlugin(plugin, { events })`: its name is local
 * to the plugin (`merge_request.pipelineFailed` is `forge.merge_request.pipelineFailed` for the
 * plugin `forge`), and so is the kind of its store it is about (`entity`, `merge_request`).
 */
export const EventDeclaration = Schema.Struct({
  name: Schema.String,
  label: Text,
  /** In English: what a model and an editor read about it. */
  description: Schema.String,
  /**
   * The fields of its data, a scalar or a list of one each. An event about an entity tells
   * references and states (`{ pipeline: "failed", sha: "…" }`), never text someone wrote.
   */
  fields: Schema.optionalKey(Schema.Record(Schema.String, RecordFieldType)),
  required: Schema.optionalKey(Schema.Array(Schema.String)),
  /** The kind of the plugin's store it happens to, by its local name. */
  entity: Schema.optionalKey(Schema.String),
  /** Its fields that hold the id of a row of the plugin's store, with its kind's local name. */
  ids: Schema.optionalKey(Schema.Record(Schema.String, Schema.String)),
  /** 1 without it; one more each time an optional field is added. */
  version: Schema.optionalKey(Schema.Number),
})
export type EventDeclaration = typeof EventDeclaration.Type

/** The kind a plugin `owner` declares with `declaration`. */
export const eventKindOf = (owner: string, declaration: EventDeclaration): EventKind => ({
  name: `${owner}.${declaration.name}`,
  owner,
  label: declaration.label,
  description: declaration.description,
  data: {
    record: declaration.fields ?? {},
    ...(declaration.required === undefined ? {} : { required: declaration.required }),
  },
  ...(declaration.entity === undefined ? {} : { entity: entityKindOf(owner, declaration.entity) }),
  ...(declaration.ids === undefined
    ? {}
    : {
        ids: Object.fromEntries(
          Object.entries(declaration.ids).map(([name, kind]) => [name, entityKindOf(owner, kind)]),
        ),
      }),
  version: declaration.version ?? 1,
})

/** Which events a page or a listener reads; every field narrows. */
export const EventFilter = Schema.Struct({
  /** Only these names. */
  names: Schema.optionalKey(Schema.Array(Schema.String)),
  /** Only those of this owner (a plugin's id, `core`). */
  owner: Schema.optionalKey(Schema.String),
  /** Only those of this source's `ref` (`view:v3`). */
  ref: Schema.optionalKey(Schema.String),
  /** Only those dispatched from this session. */
  session: Schema.optionalKey(Schema.String),
  /** Only those of this run's tree (`scope.root`). */
  root: Schema.optionalKey(Schema.String),
  /** Only those that happened to this entity. */
  entity: Schema.optionalKey(EntityRef),
  /** The newest first, at most this many (`EVENT_LIMITS.page`). */
  limit: Schema.optionalKey(Schema.Number),
})
export type EventFilter = typeof EventFilter.Type

/** A name seen among the events kept: how many, when last, and who dispatched them. */
export const EventNameInfo = Schema.Struct({
  name: Schema.String,
  count: Schema.Number,
  lastAt: Schema.Number,
  owners: Schema.Array(Schema.String),
})
export type EventNameInfo = typeof EventNameInfo.Type

/** What a page reads: the events that pass its filter, newest first, and every name kept. */
export const EventsView = Schema.Struct({
  events: Schema.Array(DaiveEvent),
  /** How many pass the filter, beyond those shown. */
  total: Schema.Number,
  names: Schema.Array(EventNameInfo),
})
export type EventsView = typeof EventsView.Type

/** What dispatching gave: the event kept, or the one of the same name and key kept before. */
export const Dispatched = Schema.Struct({
  event: DaiveEvent,
  duplicate: Schema.Boolean,
})
export type Dispatched = typeof Dispatched.Type

/** The size of `data` as JSON, in bytes. */
export const dataBytes = (data: EventData): number =>
  new TextEncoder().encode(JSON.stringify(data)).length

/** Whether `event` passes `filter` (the limit aside). */
export const eventPasses = (event: DaiveEvent, filter: EventFilter): boolean =>
  (filter.names === undefined || filter.names.length === 0 || filter.names.includes(event.name)) &&
  (filter.owner === undefined || event.source.owner === filter.owner) &&
  (filter.ref === undefined || event.source.ref === filter.ref) &&
  (filter.session === undefined || event.source.session === filter.session) &&
  (filter.root === undefined || event.scope?.root === filter.root) &&
  (filter.entity === undefined ||
    (event.entity?.kind === filter.entity.kind && event.entity.id === filter.entity.id))

/** The limit of `filter`, within bounds. */
export const limitOf = (filter: EventFilter): number =>
  Math.max(1, Math.min(EVENT_LIMITS.page, Math.round(filter.limit ?? 100)))

/**
 * The view of `events` (oldest first, as they are kept) through `filter`: the newest that pass,
 * how many pass, and every name with its count.
 */
export const viewOf = (events: ReadonlyArray<DaiveEvent>, filter: EventFilter): EventsView => {
  const passing = events.filter((event) => eventPasses(event, filter))
  const limit = limitOf(filter)
  const names = new Map<string, { count: number; lastAt: number; owners: Set<string> }>()
  for (const event of events) {
    const held = names.get(event.name) ?? { count: 0, lastAt: 0, owners: new Set<string>() }
    held.count += 1
    held.lastAt = Math.max(held.lastAt, event.at)
    held.owners.add(event.source.owner)
    names.set(event.name, held)
  }
  return {
    events: passing.slice(-limit).reverse(),
    total: passing.length,
    names: [...names.entries()]
      .map(([name, held]) => ({
        name,
        count: held.count,
        lastAt: held.lastAt,
        owners: [...held.owners].sort(),
      }))
      .sort((a, b) => b.lastAt - a.lastAt),
  }
}
