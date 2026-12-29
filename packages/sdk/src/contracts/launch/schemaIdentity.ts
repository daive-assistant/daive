// What a value of a schema is known by, and what it is called: what a relation keeps of the item it
// points to, and what I read when I pick one. Pure.

import {
  type FieldType,
  isListType,
  isRecordType,
  isRequiredField,
  isTextType,
  type RecordType,
} from "../values/FieldType.ts"
import { textOf, type Value } from "../values/Value.ts"
import type { NamedSchema } from "./NamedSchema.ts"
import type { CatalogSchema } from "./namedSchemas.ts"

/** The fields an item of a schema is known by and called by. */
export interface SchemaIdentity {
  /** The field that holds its key; `null`: the id Daive gives each item. */
  readonly key: string | null
  /** The field that holds its label; `null` when nothing of it reads on one line. */
  readonly label: string | null
}

/** What a title is named most often, the first there is. */
const LABEL_NAMES = ["title", "name", "label"]

/** Whether a value of `type` reads on one line. */
const isOneLine = (type: FieldType | undefined): boolean =>
  type !== undefined &&
  !isListType(type) &&
  !isRecordType(type) &&
  type !== "text" &&
  type !== "markdown" &&
  type !== "file"

/** The fields that may be the key of an item: a line of text or a whole number each one holds. */
export const keyFieldsOf = (type: RecordType): ReadonlyArray<string> =>
  Object.entries(type.record).flatMap(([name, field]) =>
    isRequiredField(type, name) && isOneLine(field) && (isTextType(field) || field === "integer")
      ? [name]
      : [],
  )

/** The fields that may be the label of an item: those that read on one line. */
export const labelFieldsOf = (type: RecordType): ReadonlyArray<string> =>
  Object.entries(type.record).flatMap(([name, field]) => (isOneLine(field) ? [name] : []))

/** The field that says best what a record of `type` is, when nobody said which. */
export const guessedLabelOf = (type: RecordType): string | null => {
  const names = Object.keys(type.record)
  return (
    LABEL_NAMES.find((name) => type.record[name] === "string") ??
    names.find((name) => type.record[name] === "string") ??
    labelFieldsOf(type)[0] ??
    null
  )
}

/** The key and the label of the items of a schema whose shape is `type`, as it says them. */
export const identityIn = (
  type: RecordType,
  said: Pick<NamedSchema, "keyField" | "labelField">,
): SchemaIdentity => {
  const { keyField, labelField } = said
  return {
    key: keyField !== undefined && Object.hasOwn(type.record, keyField) ? keyField : null,
    label:
      labelField !== undefined && Object.hasOwn(type.record, labelField)
        ? labelField
        : guessedLabelOf(type),
  }
}

/**
 * The identity of what `schema` shapes, `null` when a relation cannot point to it: a choice, a list,
 * or what a function gives or takes, which nothing keeps. A target is known by the id of its kind and
 * a row of a store by the field its plugin says, else by its own.
 */
export const identityOf = (schema: CatalogSchema): SchemaIdentity | null => {
  const { type, source } = schema
  if (!isRecordType(type)) return null
  switch (source) {
    case "registered":
      return identityIn(type, schema)
    case "target":
      return { key: null, label: "label" }
    case "row": {
      const { key, label } = identityIn(withoutId(type), schema)
      return { key: key ?? "id", label: label ?? "id" }
    }
    default:
      return null
  }
}

const withoutId = (type: RecordType): RecordType => {
  const { id: _id, ...record } = type.record
  return { ...type, record }
}

/** `value` as the key of an item, or as its label: on one line, `null` for nothing. */
export const identityText = (value: Value | undefined, type?: FieldType): string | null => {
  const text = textOf(value ?? null, type)
    .replaceAll(/\s+/g, " ")
    .trim()
    .slice(0, 200)
  return text === "" ? null : text
}

/**
 * The schemas a relation may point to: mine first, then the kinds of targets, then the rows. A row
 * that is a target too is left out: the target says it, with its page.
 */
export const relatableSchemas = (
  schemas: ReadonlyArray<CatalogSchema>,
): ReadonlyArray<CatalogSchema> => {
  const rank = (one: CatalogSchema) =>
    one.mine === true ? 0 : one.source === "registered" ? 1 : one.source === "target" ? 2 : 3
  const targets = new Set(
    schemas.flatMap((one) => (one.source === "target" ? [`${one.name}.row`] : [])),
  )
  return schemas
    .filter((one) => identityOf(one) !== null && !targets.has(one.name))
    .toSorted((a, b) => rank(a) - rank(b))
}
