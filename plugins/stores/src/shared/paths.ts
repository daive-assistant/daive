import {
  type CatalogSchema,
  type FieldAbout,
  type FieldType,
  identityOf,
  isLabelledRef,
  isListType,
  isRecordType,
  type RecordType,
  type TargetRef,
  type Value,
} from "@daive/sdk/contracts"
import type { Item, Values } from "./items.ts"
import { fieldLabel } from "./store.ts"

/**
 * What a list or a page shows of what an item holds or points to: `company.sector`, `lines.label`.
 * A path goes through an object, a relation and each item of a list, whose values it gives together.
 * Pure: the editors, the pages and the tests read the same.
 */

/** How many names a path has at most: what a contact's company's owner is called. */
const MOST_NAMES = 3
/** How many paths an editor offers at most. */
const MOST_PATHS = 400

/** What a relation points to, or an object holds: its fields, and the one that says what it is. */
export interface Shape {
  readonly type: RecordType
  readonly label: string | null
}
/** By the name of its schema. */
export type Shapes = ReadonlyMap<string, Shape>

export const shapesOf = (schemas: ReadonlyArray<CatalogSchema>): Shapes =>
  new Map(
    schemas.flatMap((one) => {
      const identity = identityOf(one)
      return identity === null || !isRecordType(one.type)
        ? []
        : [[one.name, { type: one.type, label: identity.label }] as const]
    }),
  )

/** One value of a type: an item's own for a list, however deep. */
const oneIn = (type: FieldType): FieldType => (isListType(type) ? oneIn(type.list) : type)

/** The fields a path can go on in after `type`; `null` when it stops there. */
const insideOf = (type: FieldType, shapes: Shapes): RecordType | null => {
  const one = oneIn(type)
  if (isRecordType(one)) return one
  return typeof one === "object" && "target" in one ? (shapes.get(one.target)?.type ?? null) : null
}

/** The type of the values at `path`, and what it is called; `null` when the schemas have none. */
export const fieldAt = (
  type: RecordType,
  path: string,
  shapes: Shapes,
): { readonly type: FieldType; readonly label: string } | null => {
  const own = Object.hasOwn(type.record, path) ? type.record[path] : undefined
  if (own !== undefined) return { type: own, label: fieldLabel(type, path) }
  const names = path.split(".")
  if (names.length < 2 || names.length > MOST_NAMES) return null
  let inside: RecordType | null = type
  let held: FieldType | undefined
  let many = false
  const labels: Array<string> = []
  for (const name of names) {
    if (held !== undefined) {
      many = many || isListType(held)
      inside = insideOf(held, shapes)
    }
    if (inside === null || !Object.hasOwn(inside.record, name)) return null
    held = inside.record[name]
    labels.push(fieldLabel(inside, name))
  }
  if (held === undefined) return null
  return { type: many ? { list: oneIn(held) } : held, label: labels.join(" › ") }
}

/** The paths that lead further than the fields of `type`, those of a field together. */
export const pathsOf = (type: RecordType, shapes: Shapes): ReadonlyArray<string> => {
  const found: Array<string> = []
  const walk = (inside: RecordType, before: ReadonlyArray<string>) => {
    for (const [name, field] of Object.entries(inside.record)) {
      // A name with a point in it leads nowhere: it would be read as two.
      if (found.length >= MOST_PATHS || name.includes(".")) continue
      const path = [...before, name]
      if (path.length > 1) found.push(path.join("."))
      const next = path.length < MOST_NAMES ? insideOf(field, shapes) : null
      if (next !== null) walk(next, path)
    }
  }
  walk(type, [])
  return found
}

/**
 * `type` with each path of `paths` as a field of its own: what shows an item reads both alike. A path
 * the schemas do not have is left out.
 */
export const widened = (
  type: RecordType,
  paths: ReadonlyArray<string>,
  shapes: Shapes,
): RecordType => {
  const added = paths.flatMap((path) => {
    if (Object.hasOwn(type.record, path)) return []
    const field = fieldAt(type, path, shapes)
    return field === null ? [] : [{ path, ...field }]
  })
  if (added.length === 0) return type
  const about: ReadonlyArray<readonly [string, FieldAbout]> = added.map(({ path, label }) => [
    path,
    { label },
  ])
  return {
    ...type,
    record: {
      ...type.record,
      ...Object.fromEntries(added.map((one) => [one.path, one.type])),
    },
    about: { ...type.about, ...Object.fromEntries(about) },
  }
}

/** What the item a relation points to holds now; `null`: it is not known here. */
export type Related = (ref: TargetRef) => Values | null

const everyOne = (value: Value | undefined): ReadonlyArray<Value> =>
  value === undefined || value === null
    ? []
    : Array.isArray(value)
      ? (value as ReadonlyArray<Value>).flatMap(everyOne)
      : [value]

/** What `value` holds, field by field: the item it points to, or itself. */
const fieldsOf = (value: Value, related: Related): Values => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return {}
  const own = value as Values
  return isLabelledRef(value) ? (related(value) ?? own) : own
}

/** Each value a path goes through, step by step: the last step is what it leads to. */
const stepsOf = (
  values: Values,
  path: string,
  related: Related,
): ReadonlyArray<ReadonlyArray<Value>> => {
  if (Object.hasOwn(values, path)) return [everyOne(values[path])]
  const steps: Array<ReadonlyArray<Value>> = []
  let held: ReadonlyArray<Values> = [values]
  for (const name of path.split(".")) {
    const found = held.flatMap((one) => everyOne(Object.hasOwn(one, name) ? one[name] : undefined))
    steps.push(found)
    held = found.map((one) => fieldsOf(one, related))
  }
  return steps
}

/** The targets and items `paths` lead to or go through in `items`, as far as `related` knows them. */
export const refsIn = (
  items: ReadonlyArray<Pick<Item, "values">>,
  paths: ReadonlyArray<string>,
  related: Related,
): ReadonlyArray<TargetRef> =>
  items.flatMap(({ values }) =>
    paths.flatMap((path) =>
      stepsOf(values, path, related)
        .flat()
        .flatMap((one) => (isLabelledRef(one) ? [{ kind: one.kind, id: one.id }] : [])),
    ),
  )

/** `item` with the value of each path of `wide` that is not a field of `type`: see `widened`. */
export const widenedItem = (
  item: Item,
  type: RecordType,
  wide: RecordType,
  related: Related,
): Item => {
  const added = Object.entries(wide.record).flatMap(([path, field]) => {
    if (Object.hasOwn(type.record, path)) return []
    const found = stepsOf(item.values, path, related).at(-1) ?? []
    const [first] = found
    if (first === undefined) return []
    return [[path, isListType(field) ? found : first] as const]
  })
  return added.length === 0
    ? item
    : { ...item, values: { ...item.values, ...Object.fromEntries(added) } }
}
