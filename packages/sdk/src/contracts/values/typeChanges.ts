// What changed from a type to the next: what a schema says now against what it said when something
// that uses it was last checked, and whether that still fits. Pure.

import {
  assignable,
  type FieldType,
  isListType,
  isRecordType,
  isRequiredField,
  type RecordType,
} from "./FieldType.ts"

/**
 * What a change may break: `reads`, what takes values of the type and was written for the former
 * one (a field it reads is gone, or may be missing now); `gives`, what makes them.
 */
export interface Breaks {
  readonly reads: boolean
  readonly gives: boolean
}

/** One difference, at its place: `author.name`, `lines[].price`; empty for the whole value. */
export type TypeChange = { readonly at: string; readonly breaks: Breaks } & (
  | { readonly _tag: "Added"; readonly type: FieldType; readonly required: boolean }
  | { readonly _tag: "Removed" }
  | { readonly _tag: "Required"; readonly required: boolean }
  | { readonly _tag: "Type"; readonly from: FieldType; readonly to: FieldType }
  | {
      readonly _tag: "Values"
      readonly added: ReadonlyArray<string>
      readonly removed: ReadonlyArray<string>
    }
)

const fieldChanges = (
  before: RecordType,
  after: RecordType,
  at: string,
): ReadonlyArray<TypeChange> => {
  const under = (name: string) => (at === "" ? name : `${at}.${name}`)
  const has = (type: RecordType, name: string) => Object.hasOwn(type.record, name)
  const names = [
    ...Object.keys(before.record),
    ...Object.keys(after.record).filter((name) => !has(before, name)),
  ]
  return names.flatMap((name): ReadonlyArray<TypeChange> => {
    const place = under(name)
    const [was, is] = [isRequiredField(before, name), isRequiredField(after, name)]
    if (!has(after, name)) {
      return [{ _tag: "Removed", at: place, breaks: { reads: true, gives: false } }]
    }
    const next = after.record[name] as FieldType
    if (!has(before, name)) {
      const breaks = { reads: false, gives: is }
      return [{ _tag: "Added", at: place, type: next, required: is, breaks }]
    }
    return [
      ...(was === is
        ? []
        : [
            {
              _tag: "Required",
              at: place,
              required: is,
              breaks: { reads: was, gives: is },
            } as const,
          ]),
      ...typeChanges(before.record[name] as FieldType, next, place),
    ]
  })
}

/**
 * What a value may hold in `after` and not in `before`, or the other way round, whatever the depth.
 * None when only words changed (a label, a description), or the schema a part refers to.
 */
export const typeChanges = (
  before: FieldType,
  after: FieldType,
  at = "",
): ReadonlyArray<TypeChange> => {
  if (isListType(before) && isListType(after))
    return typeChanges(before.list, after.list, `${at}[]`)
  if (isRecordType(before) && isRecordType(after)) return fieldChanges(before, after, at)
  if (
    typeof before === "object" &&
    typeof after === "object" &&
    "choice" in before &&
    "choice" in after
  ) {
    const added = after.choice.filter((one) => !before.choice.includes(one))
    const removed = before.choice.filter((one) => !after.choice.includes(one))
    if (added.length === 0 && removed.length === 0) return []
    const breaks = { reads: added.length > 0, gives: removed.length > 0 }
    return [{ _tag: "Values", at, added, removed, breaks }]
  }
  const same =
    typeof before === "object" && typeof after === "object"
      ? "target" in before && "target" in after && before.target === after.target
      : before === after
  if (same) return []
  const breaks = { reads: !assignable(after, before), gives: !assignable(before, after) }
  return [{ _tag: "Type", at, from: before, to: after, breaks }]
}
