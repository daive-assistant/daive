import { type FieldType, isListType, isRecordType, isRequiredField } from "./FieldType.ts"
import type { Value } from "./Value.ts"

/**
 * What a path reads under a value, and its type: the dots of a reference (`review.findings.file`),
 * the same wherever one is written (a workflow, a Markdown template). Pure.
 */

/**
 * The value at `path` under `value`. A field of a record is that field; on a list, a field of its
 * records is that field of each, lists of them put together, and `count` its length. What is not
 * there is `null`.
 */
export const valueAt = (value: Value, path: ReadonlyArray<string>): Value => {
  const [field, ...rest] = path
  if (field === undefined) return value
  if (Array.isArray(value)) {
    if (field === "count" && !value.some((one) => isObject(one) && Object.hasOwn(one, "count"))) {
      return valueAt(value.length, rest)
    }
    // A list in each of them is one list of all (`findings.tags`), as its type says (`typeAt`).
    return value.flatMap((one) => valueAt(one, path))
  }
  if (!isObject(value) || !Object.hasOwn(value, field)) return null
  return valueAt(value[field] ?? null, rest)
}

const isObject = (value: Value): value is { readonly [key: string]: Value } =>
  typeof value === "object" && value !== null && !Array.isArray(value)

/** The type at `path` under a value of `type` (as `valueAt` reads it), `null` when there is none. */
export const typeAt = (type: FieldType, path: ReadonlyArray<string>): FieldType | null => {
  const [field, ...rest] = path
  if (field === undefined) return type
  if (isListType(type)) {
    const item = type.list
    const within =
      (isRecordType(item) && Object.hasOwn(item.record, field)) ||
      (isListType(item) && field !== "count")
    if (!within) return field === "count" ? typeAt("integer", rest) : null
    const inner = typeAt(item, path)
    return inner === null ? null : isListType(inner) ? inner : { list: inner }
  }
  if (isRecordType(type)) {
    const inner = Object.hasOwn(type.record, field) ? type.record[field] : undefined
    return inner === undefined ? null : typeAt(inner, rest)
  }
  return null
}

/** Whether a value of `type` always holds what `path` reads in it (`typeAt`): no field left out on the way. */
export const alwaysAt = (type: FieldType, path: ReadonlyArray<string>): boolean => {
  const [field, ...rest] = path
  if (field === undefined) return true
  if (isListType(type)) {
    // The number of items is always there; a field of each is when each of them holds it.
    const counts = field === "count" && !(isRecordType(type.list) && "count" in type.list.record)
    return counts || alwaysAt(type.list, path)
  }
  if (!isRecordType(type)) return true
  const inner = Object.hasOwn(type.record, field) ? type.record[field] : undefined
  return inner !== undefined && isRequiredField(type, field) && alwaysAt(inner, rest)
}
