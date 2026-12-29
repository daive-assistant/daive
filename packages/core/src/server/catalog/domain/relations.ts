import {
  type DeclaredStore,
  fieldValueOf,
  identityIn,
  identityOf,
  identityText,
  isRecordType,
  type NamedSchema,
  namedSchemasOf,
  RELATION_ITEMS,
  type RecordType,
  type RelationItem,
  type TargetSnapshot,
  type TargetSummary,
  type Value,
} from "@daive/sdk/contracts"

/**
 * What a relation (`{ target }`) points to, as one shape: a target by the id of its kind, an item of
 * a schema by its key, a row of a store by the key its plugin says, else by its id. Pure.
 */

const summaryOf = (snapshot: TargetSnapshot): TargetSummary => {
  const { ref, label, title, url, href } = snapshot
  return { ref, label, title, url, href, stages: [] }
}

/** A target as the item of the schema of its kind: its built-in fields, then its own. */
export const itemOfTarget = (
  snapshot: TargetSnapshot,
  fields: ReadonlyArray<string>,
): RelationItem => ({
  target: summaryOf(snapshot),
  values: Object.fromEntries(
    fields.flatMap((name) => {
      const value = fieldValueOf(snapshot, name)
      return value === undefined || value === null ? [] : [[name, value] as const]
    }),
  ),
})

/** A target `schema` shapes as an item of it: known by its key, called by its label. */
export const itemOfSchema = (
  schema: NamedSchema,
  snapshot: TargetSnapshot,
  values: Readonly<Record<string, Value>>,
): RelationItem => {
  const type: RecordType = isRecordType(schema.type) ? schema.type : { record: {} }
  const { key, label } = identityIn(type, schema)
  const id = key === null ? null : identityText(values[key], type.record[key])
  const called = label === null ? null : identityText(values[label], type.record[label])
  return {
    target: {
      ...summaryOf(snapshot),
      ref: { kind: schema.name, id: id ?? snapshot.ref.id },
      label: called ?? snapshot.label,
      title: called ?? snapshot.title,
    },
    values,
  }
}

const isValue = (value: unknown): value is Value =>
  value !== undefined && value !== null && typeof value !== "function"

/** A row of a store: the part of it read here. */
interface Row {
  readonly id: string | number
  readonly data: Readonly<Record<string, unknown>>
}

/** The rows of `kind` (`<plugin>.<kind>.row`) as items: what its plugin declares of them. */
export const itemsOfRows = (
  name: string,
  store: DeclaredStore,
  rows: ReadonlyArray<Row>,
): ReadonlyArray<RelationItem> => {
  const [schema] = namedSchemasOf({
    schemas: [],
    functions: [],
    operations: [],
    targetKinds: [],
    stores: [store],
  }).filter((one) => one.name === name)
  if (schema === undefined || !isRecordType(schema.type)) return []
  const { record } = schema.type
  const { key, label } = identityOf(schema) ?? { key: null, label: null }
  return rows.map(({ id, data }) => {
    const values: Record<string, Value> = { id }
    for (const field of Object.keys(record)) {
      const value = data[field]
      if (field !== "id" && isValue(value)) values[field] = value
    }
    const known = (key === null ? null : identityText(values[key], record[key])) ?? String(id)
    const called = (label === null ? null : identityText(values[label], record[label])) ?? known
    return {
      target: {
        ref: { kind: name, id: known },
        label: called,
        title: called,
        url: null,
        href: null,
        stages: [],
      },
      values,
    }
  })
}

/** What the name of the schema of a row ends with (`namedSchemasOf`). */
const ROW = ".row"

/** The store that keeps the rows of the schema `name`, and their kind in it; `null` for no row. */
export const rowsNamed = (
  name: string,
  stores: ReadonlyArray<DeclaredStore>,
): { readonly store: DeclaredStore; readonly kind: string } | null => {
  if (!name.endsWith(ROW)) return null
  const whole = name.slice(0, -ROW.length)
  for (const store of stores) {
    if (store.kinds.some((one) => one.kind === whole)) {
      return { store, kind: whole.slice(store.plugin.length + 1) }
    }
  }
  return null
}

const plain = (text: string): string =>
  text.normalize("NFD").replaceAll(/\p{M}/gu, "").toLowerCase()

/** The items whose label, title or key holds every word of `search`: those that start with it first. */
export const searched = (
  items: ReadonlyArray<TargetSummary>,
  search: string,
): ReadonlyArray<TargetSummary> => {
  const asked = plain(search.trim())
  const words = asked.split(/\s+/).filter((word) => word !== "")
  const found = items.filter(({ ref, label, title }) => {
    const text = plain(`${label} ${title} ${ref.id}`)
    return words.every((word) => text.includes(word))
  })
  const starts = (one: TargetSummary) => plain(one.label).startsWith(asked)
  return (
    asked === "" ? found : found.toSorted((a, b) => Number(starts(b)) - Number(starts(a)))
  ).slice(0, RELATION_ITEMS)
}

/** The item `text` names by its key, else by its exact label when one alone has it. */
export const namedItem = (
  items: ReadonlyArray<TargetSummary>,
  text: string,
): TargetSummary | null => {
  const asked = text.trim()
  if (asked === "") return null
  const byKey = items.find(({ ref }) => ref.id === asked)
  if (byKey !== undefined) return byKey
  const called = items.filter(({ label }) => plain(label) === plain(asked))
  return called.length === 1 ? (called[0] ?? null) : null
}

/** Each item once: two stores may hold the same key, and the first one answers. */
export const uniqueItems = (items: ReadonlyArray<RelationItem>): ReadonlyArray<RelationItem> => {
  const seen = new Set<string>()
  return items.filter(({ target: { ref } }) => {
    const key = `${ref.kind} ${ref.id}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}
