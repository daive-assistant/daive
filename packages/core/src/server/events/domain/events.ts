import {
  CUSTOM_OWNER,
  checkValue,
  type DaiveEvent,
  dataBytes,
  type EntityRef,
  EVENT_LIMITS,
  type EventCursor,
  type EventData,
  type EventKind,
  EventsMessages,
  eventOwnerOf,
  type Issue,
  isEventName,
  type Text,
  type Value,
} from "@daive/sdk/contracts"

/** The folder of the events in the home: one `<yyyymmdd>.jsonl` file per day (UTC). */
export const EVENTS_FOLDER = "events"

/** How many events are held in memory at most: the newest; the files keep the rest of the days. */
export const HELD_MAX = 20_000

const FILE = /^(\d{8})\.jsonl$/

const DAY_MS = 24 * 60 * 60_000

/** The day of `at` (epoch milliseconds), UTC: `yyyymmdd`, the name of its file. */
export const dayOf = (at: number): string =>
  new Date(at).toISOString().slice(0, 10).replaceAll("-", "")

/** The day of a file's name, or `null` for a file that is not a day's. */
export const dayOfFile = (name: string): string | null => FILE.exec(name)?.[1] ?? null

/** The first moment of the day `day` (`yyyymmdd`, UTC), the name of a day's file. */
export const startOfFileDay = (day: string): number =>
  Date.UTC(Number(day.slice(0, 4)), Number(day.slice(4, 6)) - 1, Number(day.slice(6, 8)))

/** The first day still kept at `now`: the files before it go. */
export const firstKeptDay = (now: number): string => dayOf(now - EVENT_LIMITS.keptDays * DAY_MS)

/** Whether `event` is still kept at `now`. */
export const isKept = (event: Pick<DaiveEvent, "at">, now: number): boolean =>
  now - event.at <= EVENT_LIMITS.keptDays * DAY_MS

/** The id of an event recorded at `at`: `ev-<at in base 36>-<random>`, so that it tells its day. */
export const eventIdOf = (at: number, random: string): string =>
  `ev-${at.toString(36)}-${random.slice(0, 8)}`

/** When the event `id` was recorded, read from the id (`eventIdOf`); `null` else. */
export const atOfEventId = (id: string): number | null => {
  const match = /^ev-([0-9a-z]+)-/.exec(id)
  if (match === null) return null
  const at = Number.parseInt(match[1] ?? "", 36)
  return Number.isSafeInteger(at) ? at : null
}

/** Why a new event cannot be dispatched, or `null`. */
export const refusalOf = (input: {
  readonly name: string
  readonly data: EventData
  readonly key?: string | undefined
}): Text | null => {
  if (!isEventName(input.name)) return EventsMessages.text("refused.name", { name: input.name })
  if (input.key !== undefined && input.key.length > EVENT_LIMITS.key)
    return EventsMessages.text("refused.key", { max: EVENT_LIMITS.key })
  if (dataBytes(input.data) > EVENT_LIMITS.dataBytes)
    return EventsMessages.text("refused.data", { max: EVENT_LIMITS.dataBytes })
  return null
}

/** What makes an event of `name` and `key` a duplicate: both. */
export const eventKeyOf = (name: string, key: string): string => `${name}\n${key}`

/** The last event of each name and key kept: its id and moment, what a duplicate gives back. */
export type KeyIndex = Map<string, { readonly id: string; readonly at: number }>

/** The keys of `events` (oldest first): the last event of each name and key. */
export const keyIndexOf = (events: ReadonlyArray<DaiveEvent>): KeyIndex => {
  const index: KeyIndex = new Map()
  for (const event of events) {
    if (event.key !== undefined && event.key !== "") {
      index.set(eventKeyOf(event.name, event.key), { id: event.id, at: event.at })
    }
  }
  return index
}

/**
 * The event a new one of `name` and `key` would duplicate, by its id and moment, among every event
 * kept (`index`: the kept days', not only those held in memory); none without a key.
 */
export const duplicateIn = (
  index: ReadonlyMap<string, { readonly id: string; readonly at: number }>,
  name: string,
  key: string | undefined,
): { readonly id: string; readonly at: number } | undefined =>
  key === undefined || key === "" ? undefined : index.get(eventKeyOf(name, key))

/** `index` without the keys of events no longer kept at `now`. */
export const keptKeys = (
  index: ReadonlyMap<string, { readonly id: string; readonly at: number }>,
  now: number,
): KeyIndex => {
  const kept = new Map(index)
  for (const [key, held] of index) {
    if (!isKept(held, now)) kept.delete(key)
  }
  return kept
}

/**
 * The moment of a new event: now, or just after the last one when now is not later. Each event
 * has its own moment, in the order they were recorded, so that a cursor by moment (`eventsAfter`)
 * never drops one recorded in the same millisecond as another.
 */
export const nextEventAt = (now: number, last: number): number => Math.max(now, last + 1)

/** Every string of `value`, through `scrub`, the rest as it is. */
export const scrubValue = (value: Value, scrub: (text: string) => string): Value => {
  if (typeof value === "string") return scrub(value)
  if (Array.isArray(value)) return value.map((one) => scrubValue(one, scrub))
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([key, one]) => [key, scrubValue(one as Value, scrub)]),
    )
  }
  return value
}

/** `held` with `event` added, the oldest dropped beyond `HELD_MAX`. */
export const withEvent = (
  held: ReadonlyArray<DaiveEvent>,
  event: DaiveEvent,
): ReadonlyArray<DaiveEvent> => {
  const next = [...held, event]
  return next.length > HELD_MAX ? next.slice(next.length - HELD_MAX) : next
}

/** The events of `held` (oldest first) about `entity`, the newest first, `limit` at most. */
export const eventsAbout = (
  held: ReadonlyArray<DaiveEvent>,
  entity: EntityRef,
  limit: number,
): ReadonlyArray<DaiveEvent> => {
  const found: Array<DaiveEvent> = []
  for (let n = held.length - 1; n >= 0 && found.length < limit; n--) {
    const event = held[n]
    if (event?.entity?.id === entity.id && event.entity.kind === entity.kind) found.push(event)
  }
  return found
}

/**
 * Why `owner` may not record `name`, or `null`: each owner records the events of its own
 * namespace (`core.*` the core, `<plugin>.*` a plugin), and anyone the custom ones (`custom.*`).
 */
export const namespaceRefusal = (name: string, owner: string): Text | null => {
  const named = eventOwnerOf(name)
  return named === owner || named === CUSTOM_OWNER
    ? null
    : EventsMessages.text("refused.namespace", { name, owner })
}

/**
 * Why `data` does not follow `kind`, as an issue whose `at` starts at `data`, or `null`. A field
 * the kind does not name is let through: a kind only gains fields.
 */
export const dataIssue = (kind: EventKind, data: EventData): Issue | null => {
  const issue = checkValue(kind.data, data)
  if (issue === null) return null
  return { ...issue, at: issue.at === undefined ? "data" : `data.${issue.at}` }
}

/**
 * Why `name` cannot be recorded as `kind` says (`null`: undeclared) about `entity`, or `null` when
 * it can. A declared kind's event is about the kind of entity it names, and about none when it
 * names none; an undeclared custom event is recorded untyped, about anything.
 */
export const kindRefusal = (
  name: string,
  kind: EventKind | null,
  data: EventData,
  entity?: EntityRef | undefined,
): { readonly message: Text; readonly issues?: ReadonlyArray<Issue> } | null => {
  if (kind === null) {
    return eventOwnerOf(name) === CUSTOM_OWNER
      ? null
      : { message: EventsMessages.text("refused.undeclared", { name }) }
  }
  if (kind.entity !== entity?.kind) {
    return { message: EventsMessages.text("refused.entity", { name }) }
  }
  const issue = dataIssue(kind, data)
  return issue === null
    ? null
    : { message: EventsMessages.text("refused.dataShape", { name }), issues: [issue] }
}

/** Why `owner` cannot declare `kinds`, or `null`: a bug of the owner, which fails its load. */
export const declarationProblem = (
  owner: string,
  kinds: ReadonlyArray<EventKind>,
): string | null => {
  const seen = new Set<string>()
  for (const kind of kinds) {
    if (!isEventName(kind.name)) {
      return `The event "${kind.name}" of ${owner} has no valid name: segments of letters, digits, _ or -, joined by dots.`
    }
    if (kind.owner !== owner || eventOwnerOf(kind.name) !== owner) {
      return `The event "${kind.name}" of ${owner} is outside its namespace "${owner}.".`
    }
    if (seen.has(kind.name)) return `${owner} declares the event "${kind.name}" twice.`
    seen.add(kind.name)
  }
  return null
}

/**
 * The events of `held` (oldest first) after `from`; all of them without it. A cursor's event no
 * longer held is older than every held one (the newest are held): those of its very moment came
 * after it too. A cursor that names no event (a moment alone: the very first start) reads what
 * came after that moment.
 */
export const eventsAfter = (
  held: ReadonlyArray<DaiveEvent>,
  from: EventCursor | null,
): ReadonlyArray<DaiveEvent> => {
  if (from === null) return held
  const index = held.findIndex((event) => event.id === from.id)
  if (index !== -1) return held.slice(index + 1)
  const named = atOfEventId(from.id) !== null
  return held.filter((event) => event.at > from.at || (named && event.at === from.at))
}
