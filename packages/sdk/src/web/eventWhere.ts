import type { EventKind, FieldType } from "../contracts/index.ts"

/** A value a condition holds a field of an event's data to: a text, a number, yes or no. */
export type ConditionScalar = string | number | boolean

/** The conditions on one event: fields of its data, each held to a value, in the order set. */
export type EventWhere = Readonly<Record<string, ConditionScalar>>

/**
 * Whether a field of an event's data can be held to a value: a scalar a condition compares as it
 * is (text, number, yes or no, a choice), not a list, an object, a file, a date or a target. Pure.
 */
export const isEventConditionField = (type: FieldType): boolean =>
  typeof type === "string" ? !["file", "date", "datetime"].includes(type) : "choice" in type

/** The fields of a kind a condition can hold to a value, in its order. Pure. */
export const eventConditionFieldsOf = (
  kind: EventKind,
): ReadonlyArray<{ readonly name: string; readonly type: FieldType }> =>
  Object.entries(kind.data.record)
    .filter(([, type]) => isEventConditionField(type))
    .map(([name, type]) => ({ name, type }))

/** The value a new condition on a field of `type` starts with. Pure. */
export const conditionStartValueOf = (type: FieldType): ConditionScalar => {
  if (type === "number" || type === "integer") return 0
  if (type === "boolean") return true
  if (typeof type === "object" && "choice" in type) return type.choice[0] ?? ""
  return ""
}

/** The condition "Add a condition" adds: the first field without one, `null` when none. Pure. */
export const nextEventConditionOf = (
  kind: EventKind,
  where: EventWhere,
): { readonly field: string; readonly value: ConditionScalar } | null => {
  const free = eventConditionFieldsOf(kind).find((field) => !(field.name in where))
  return free === undefined ? null : { field: free.name, value: conditionStartValueOf(free.type) }
}

/** The condition on `field` set to `value`, in its place when it had one. Pure. */
export const whereWithCondition = (
  where: EventWhere,
  field: string,
  value: ConditionScalar,
): EventWhere => ({ ...where, [field]: value })

/** The condition on `field` moved to `to`, with `value`, in its place. Pure. */
export const whereWithConditionField = (
  where: EventWhere,
  field: string,
  to: string,
  value: ConditionScalar,
): EventWhere =>
  Object.fromEntries(
    Object.entries(where).flatMap(([one, held]) =>
      one === field ? [[to, value]] : one === to ? [] : [[one, held]],
    ),
  )

/** The condition on `field` dropped. Pure. */
export const whereWithoutCondition = (where: EventWhere, field: string): EventWhere =>
  Object.fromEntries(Object.entries(where).filter(([one]) => one !== field))
