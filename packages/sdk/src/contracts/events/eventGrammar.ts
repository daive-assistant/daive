import {
  type FilterField,
  type FilterGrammar,
  type FilterSubject,
  filterMatches,
  parseFilter,
} from "../filters/filter.ts"
import type { EventMatch, WakeFacts } from "../sessions/Sleep.ts"
import type { FieldType } from "../values/FieldType.ts"
import type { DaiveEvent, EventData, EventKind } from "./Event.ts"

/**
 * What can be said of a kind of event's data, as the filters say it (`contracts/filters/filter.ts`):
 * a `choice` field is a `choice`, a `boolean` a `flag`, a `number` (or a whole one) a `number`. A `string` (or any
 * text someone wrote) is not there: what waits for an event never reads a word of it. Names in
 * `snake_case` (`pipelineStatus` → `pipeline_status`). Pure: a sleep (02), a subscription (26).
 */

/** `name` as a filter writes it: `pipelineStatus` → `pipeline_status`. */
export const snakeCaseOf = (name: string): string =>
  name
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .replace(/[^A-Za-z0-9_]/g, "_")
    .toLowerCase()

/** The field of a filter a field of an event's data reads as, if it is one. */
const filterFieldOf = (name: string, type: FieldType): FilterField | null => {
  if (typeof type === "object" && "choice" in type) {
    return { name: snakeCaseOf(name), type: "choice", choices: [...type.choice] }
  }
  if (type === "boolean") return { name: snakeCaseOf(name), type: "flag" }
  if (type === "number" || type === "integer") return { name: snakeCaseOf(name), type: "number" }
  return null
}

/** The fields a filter on `kind` may name, in the order the kind declares them. */
export const eventGrammar = (kind: EventKind): FilterGrammar => ({
  fields: Object.entries(kind.data.record).flatMap(([name, type]) => {
    const field = filterFieldOf(name, type)
    return field === null ? [] : [field]
  }),
})

/** What a filter on `kind` reads of `data`: its `choice`, `boolean` and `number` fields alone. */
export const eventSubjectOf = (kind: EventKind, data: EventData): FilterSubject => {
  const subject: Record<string, string | number | boolean | null> = {}
  for (const [name, type] of Object.entries(kind.data.record)) {
    if (filterFieldOf(name, type) === null) continue
    const value = data[name]
    subject[snakeCaseOf(name)] =
      typeof value === "string" || typeof value === "number" || typeof value === "boolean"
        ? value
        : null
  }
  return subject
}

/**
 * What Claude may read of an event of `kind`: its `choice` fields whose value is in the list, its
 * `number` and `boolean` fields, by their declared names. Never a `string`.
 */
export const eventFactsOf = (kind: EventKind, data: EventData): WakeFacts => {
  const facts: Record<string, string | number | boolean> = {}
  for (const [name, type] of Object.entries(kind.data.record)) {
    const value = data[name]
    if (typeof type === "object" && "choice" in type) {
      if (typeof value === "string" && type.choice.includes(value)) facts[name] = value
    } else if (type === "number" || type === "integer") {
      if (typeof value === "number" && Number.isFinite(value)) facts[name] = value
    } else if (type === "boolean") {
      if (typeof value === "boolean") facts[name] = value
    }
  }
  return facts
}

/**
 * Whether `event` is the one `match` waits for. A kind nobody declares (`kind` undefined or of
 * another name) or a filter that does not read lets nothing through.
 */
export const eventMatches = (
  kind: EventKind | null | undefined,
  match: EventMatch,
  event: DaiveEvent,
): boolean => {
  if (kind === null || kind === undefined || kind.name !== match.name) return false
  if (event.name !== match.name) return false
  if (
    match.entity !== null &&
    (event.entity?.kind !== match.entity.kind || event.entity.id !== match.entity.id)
  ) {
    return false
  }
  const grammar = eventGrammar(kind)
  const parsed = parseFilter(grammar, match.where)
  if (parsed._tag === "Error") return false
  return filterMatches(grammar, parsed.filter, eventSubjectOf(kind, event.data), null)
}
