import {
  type CatalogSchema,
  type FieldAbout,
  type FieldType,
  guessedLabelOf,
  type Issue,
  isListType,
  isRecordType,
  issueOf,
  literal,
  type NamedSchema,
  type RecordType,
  type Text,
} from "@daive/sdk/contracts"
import { Schema } from "effect"
import { StoresMessages } from "../messages.ts"

const t = StoresMessages.text

/** The version of a store's file this plugin writes, and the only one it reads. */
export const STORE_VERSION = 1

/**
 * A store's name, that of its file: lower case words joined by `_`. It is also the kind of its
 * items as targets and what its functions start with (`contacts_remove`), 40 characters at most.
 */
const STORE_NAME_PATTERN = /^[a-z][a-z0-9]*(?:_[a-z0-9]+)*$/
const STORE_NAME_LENGTH = 32

export const isStoreName = (name: string): boolean =>
  name.length <= STORE_NAME_LENGTH && STORE_NAME_PATTERN.test(name)

/** The name a title gives: `Clients & leads` → `clients_leads`; empty when nothing of it is left. */
export const storeNameOf = (title: string): string =>
  title
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^[^a-z]+/, "")
    .slice(0, STORE_NAME_LENGTH)
    .replace(/_+$/, "")

/**
 * A field put somewhere: `half` shares its line with the next one. On a page, it may be one of what
 * a field holds or points to (`company.sector`).
 */
export const PlacedField = Schema.Struct({
  field: Schema.String,
  width: Schema.optionalKey(Schema.Literal("half")),
})
export type PlacedField = typeof PlacedField.Type

/** Some fields together, under a title or none. */
export const Section = Schema.Struct({
  title: Schema.optionalKey(Schema.String),
  description: Schema.optionalKey(Schema.String),
  /** On the page of an item: in the column on the right. */
  aside: Schema.optionalKey(Schema.Literal(true)),
  fields: Schema.Array(PlacedField),
})
export type Section = typeof Section.Type

/** What a list is sorted by: a field, or when an item was made or changed. */
export const SORT_CREATED = "$created"
export const SORT_CHANGED = "$changed"
export const Sort = Schema.Struct({
  field: Schema.String,
  descending: Schema.optionalKey(Schema.Literal(true)),
})
export type Sort = typeof Sort.Type

export const LIST_LAYOUTS = ["table", "cards"] as const
export const ListLayout = Schema.Struct({
  layout: Schema.Literals(LIST_LAYOUTS),
  /**
   * What shows after the item's title, in order: a field, or one of what it holds or points to
   * (`company.sector`).
   */
  columns: Schema.Array(Schema.String),
  sort: Schema.optionalKey(Sort),
})
export type ListLayout = typeof ListLayout.Type

/**
 * A store of mine, kept in the project, in git: `<project>/stores/<name>.json`. It says which of my
 * schemas shapes its items and how they show; the items themselves are data of this machine. What
 * it leaves out is made up from the schema (`formOf`, `pageOf`, `listOf`), and follows it.
 */
export const StoreDocument = Schema.Struct({
  version: Schema.Literal(STORE_VERSION),
  title: Schema.String,
  /** One sentence: what it holds. */
  description: Schema.String,
  /** What one item is called: "Contact". */
  singular: Schema.String,
  /** A lucide icon's name, and a button color of the theme. */
  icon: Schema.optionalKey(Schema.String),
  color: Schema.optionalKey(Schema.String),
  /** The whole name of the schema of an item, an object: `schemas.contact`. */
  schema: Schema.String,
  /** The field an item is called by; without it, the label of the schema. */
  titleField: Schema.optionalKey(Schema.String),
  /** The fields I filter by. */
  indexes: Schema.Array(Schema.String),
  list: Schema.optionalKey(ListLayout),
  form: Schema.optionalKey(Schema.Array(Section)),
  page: Schema.optionalKey(Schema.Array(Section)),
})
export type StoreDocument = typeof StoreDocument.Type

/** A store as its file holds it. */
export const storeText = (document: StoreDocument): string =>
  `${JSON.stringify(document, null, 2)}\n`

/** The title of a store, as I wrote it: its name without one. */
export const titleOf = (name: string, document: StoreDocument | null): string =>
  document?.title.trim() || name

/** What one of its items is called. */
export const singularOf = (name: string, document: StoreDocument): string =>
  document.singular.trim() || titleOf(name, document)

// ——— The fields of a schema ———

/** `type` when a store can be made of it: an object with at least one field. */
export const itemTypeOf = (type: FieldType): RecordType | null =>
  isRecordType(type) && Object.keys(type.record).length > 0 ? type : null

/** The schemas a store can be made of: objects, mine first; never the items of a store itself. */
export const itemSchemasOf = (
  schemas: ReadonlyArray<CatalogSchema>,
): ReadonlyArray<CatalogSchema> =>
  schemas
    .filter((one) => one.source === "registered" && itemTypeOf(one.type) !== null)
    .toSorted((a, b) => Number(b.mine === true) - Number(a.mine === true))

/** What a field is called, as its schema says. */
export const fieldLabel = (type: RecordType, name: string): string => {
  const about: FieldAbout | undefined = type.about?.[name]
  if (about?.label !== undefined && about.label.trim() !== "") return about.label
  const words = name
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replaceAll(/[_-]+/g, " ")
    .trim()
    .toLowerCase()
  return words === "" ? name : `${words.charAt(0).toUpperCase()}${words.slice(1)}`
}
export const fieldLabelText = (type: RecordType, name: string): Text =>
  literal(fieldLabel(type, name))

/** A type as one of its values: an item's own for a list. */
const oneOf = (type: FieldType): FieldType => (isListType(type) ? type.list : type)

/** How a field is filtered: by some of its values, or between two of them. */
export type FilterShape = "values" | "range"

/** `null`: a field that cannot be an index (a long text, an object). */
export const filterShapeOf = (type: FieldType): FilterShape | null => {
  const one = oneOf(type)
  if (typeof one === "object") return "choice" in one || "target" in one ? "values" : null
  if (one === "text" || one === "markdown" || one === "file") return null
  if (one === "number" || one === "integer" || one === "date" || one === "datetime") {
    return isListType(type) ? null : "range"
  }
  return "values"
}

/** Whether items have an order by this field. */
export const isSortable = (type: FieldType): boolean =>
  !isListType(type) && filterShapeOf(type) !== null

/** Whether a field reads on one line. */
export const isShort = (type: FieldType): boolean => filterShapeOf(type) !== null

/** Whether a list can show it: a short field, or an object by its label. */
export const isColumn = (type: FieldType): boolean => isShort(type) || isRecordType(oneOf(type))

/** The indexes a new store starts with: what sorts items in a few groups. */
export const suggestedIndexes = (type: RecordType): ReadonlyArray<string> =>
  Object.entries(type.record).flatMap(([name, field]) => {
    const one = oneOf(field)
    return one === "boolean" || (typeof one === "object" && "choice" in one) ? [name] : []
  })

/** The field an item is called by. */
export const titleFieldOf = (
  type: RecordType,
  document: Pick<StoreDocument, "titleField">,
): string => {
  const names = Object.keys(type.record)
  const asked = document.titleField
  if (asked !== undefined && names.includes(asked)) return asked
  return guessedLabelOf(type) ?? names[0] ?? ""
}

/** `document` whose items are called by the label of their schema, unless the store says another field. */
export const calledBy = (
  document: StoreDocument,
  schema: Pick<NamedSchema, "labelField">,
): StoreDocument =>
  document.titleField !== undefined || schema.labelField === undefined
    ? document
    : { ...document, titleField: schema.labelField }

/**
 * What is wrong with a store, each problem at its field. Pure: the editor shows them as I type, the
 * server refuses a save that has any. `type`: the shape of its schema now, `null` without one. A
 * field a layout names and the schema lost is no problem: it is left out.
 */
export const storeIssues = (
  document: StoreDocument,
  type: RecordType | null,
): ReadonlyArray<Issue> => {
  const found: Array<Issue> = []
  if (document.title.trim() === "") found.push(issueOf(t("issue.title"), "title"))
  if (document.schema.trim() === "") found.push(issueOf(t("issue.schemaEmpty"), "schema"))
  else if (type === null) {
    found.push(issueOf(t("issue.schema", { name: document.schema }), "schema"))
  }
  if (type === null) return found
  for (const field of document.indexes) {
    const held = type.record[field]
    if (held !== undefined && filterShapeOf(held) === null) {
      found.push(issueOf(t("issue.index", { field: fieldLabel(type, field) }), "indexes"))
    }
  }
  return found
}
