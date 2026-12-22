// The named schemas of the catalog, and the copies made of them. A type that uses a schema is a
// copy of it, whole, that says its name (`named`): it validates, launches and is approved without
// the schema, which may change or go. The link only tells whether the copy is still what the schema
// says now. Pure.

import { type Launchable, type Subject, subjectKey } from "../actions/Action.ts"
import type { InputSpec, OutputSpec } from "../actions/Specs.ts"
import type { DeclaredField, DeclaredStore } from "../store/Declared.ts"
import {
  type FieldType,
  isFileType,
  isListType,
  isRecordType,
  type RecordType,
  someType,
} from "../values/FieldType.ts"
import { canonicalJson } from "../values/fingerprint.ts"
import { literal, type Text } from "../values/Text.ts"
import { schemaOfType } from "../values/typeSchema.ts"
import { variableRoute } from "../variables/ProjectVariable.ts"
import type { CatalogSnapshot } from "./CatalogRpcs.ts"
import type { NamedSchema } from "./NamedSchema.ts"

/** The types that may have a name, and be a copy of one that does. */
export type NameableType = Extract<
  FieldType,
  { readonly choice: unknown } | { readonly list: unknown } | { readonly record: unknown }
>

/** Whether `type` may have a name: an object, a list or a choice. */
export const isNameable = (type: FieldType): type is NameableType =>
  typeof type === "object" && !("target" in type)

/** The whole name of the schema `type` is a copy of; `null` for a type of its own. */
export const copiedFrom = (type: FieldType): string | null =>
  isNameable(type) ? (type.named ?? null) : null

/** `type` as a type of its own: it no longer says which schema it was copied from. */
export const detached = (type: FieldType): FieldType => {
  if (!isNameable(type)) return type
  const { named: _named, ...own } = type
  return own as FieldType
}

/** A copy of `schema`, which says its name. */
export const copyOf = (schema: Pick<NamedSchema, "name" | "type">): FieldType =>
  isNameable(schema.type) ? { ...schema.type, named: schema.name } : schema.type

const said = (type: FieldType): string => canonicalJson(schemaOfType(detached(type)))

/** Whether a copy still says what its schema does: `behind` when they differ, `gone` without it. */
export type CopyState = "same" | "behind" | "gone"

/** How `type` stands to the schema it is a copy of; `null` for a type of its own. */
export const copyStateOf = (
  type: FieldType,
  schemas: ReadonlyArray<Pick<NamedSchema, "name" | "type">>,
): CopyState | null => {
  const name = copiedFrom(type)
  if (name === null) return null
  const schema = schemas.find((one) => one.name === name)
  if (schema === undefined) return "gone"
  return said(schema.type) === said(type) ? "same" : "behind"
}

// ——— The schemas there are ———

/** Where the catalog has a schema from: registered as one, or read from another declaration. */
export type SchemaSource = "registered" | "function" | "operation" | "target" | "row"

/** A schema of the catalog, with what it belongs to (the function that gives it), in words. */
export interface CatalogSchema extends NamedSchema {
  readonly source: SchemaSource
  readonly of: Text | null
}

/** Whether a type is worth a name: it has a shape of its own, and an input may take it. */
const isShaped = (type: FieldType): boolean => {
  if (someType(type, isFileType)) return false
  const shaped = (one: FieldType): boolean =>
    isListType(one)
      ? shaped(one.list)
      : isRecordType(one)
        ? Object.keys(one.record).length > 0
        : isNameable(one)
  return shaped(type)
}

const rowsOf = (store: DeclaredStore): ReadonlyArray<CatalogSchema> => {
  const typeOf = (field: DeclaredField): FieldType => {
    if (field === "string[]") return { list: "string" }
    if (typeof field === "string") return field
    return store.kinds.find((one) => one.kind === field.ref)?.id ?? "string"
  }
  return store.kinds.map(({ kind, id, fields }) => ({
    name: `${kind}.row`,
    plugin: store.plugin,
    label: literal(kind),
    description: `A row of ${kind} as the store keeps it: the fields its plugin declares.`,
    type: {
      record: {
        id,
        ...Object.fromEntries(Object.entries(fields).map(([name, field]) => [name, typeOf(field)])),
      },
      required: ["id"],
    },
    source: "row",
    of: null,
  }))
}

/**
 * Every named schema of `catalog`: those registered, then those its other declarations already
 * say, read from them: the inputs and outputs of the functions and operations that have a shape
 * (an object, a choice, a list of them), the fields of each kind of target, the rows of the stores.
 * The first of a name is kept.
 */
export const namedSchemasOf = (
  catalog: Pick<CatalogSnapshot, "schemas" | "functions" | "operations" | "targetKinds" | "stores">,
): ReadonlyArray<CatalogSchema> => {
  const calls = [
    ...catalog.functions.map((call) => ({ call, source: "function" as const })),
    ...catalog.operations.map((call) => ({ call, source: "operation" as const })),
  ]
  const all: ReadonlyArray<CatalogSchema> = [
    ...catalog.schemas.map((one) => ({ ...one, source: "registered" as const, of: null })),
    ...catalog.targetKinds.map((kind): CatalogSchema => {
      const fields = kind.fields.filter((field) => !someType(field.type, isFileType))
      return {
        name: kind.kind,
        plugin: kind.plugin,
        label: kind.label,
        description: `The fields of a target ${kind.kind}.`,
        type: {
          record: Object.fromEntries(fields.map((field) => [field.name, field.type])),
          about: Object.fromEntries(
            fields.map((field) => [field.name, { description: field.description }]),
          ),
        },
        source: "target",
        of: null,
      }
    }),
    ...calls.flatMap(({ call, source }) => [
      ...call.outputs
        .filter((one) => isShaped(one.type))
        .map((one) => ({
          name: `${call.id}.${one.name}`,
          plugin: call.plugin,
          label: one.label,
          description: one.description,
          type: one.type,
          source,
          of: call.label,
        })),
      ...call.inputs
        .filter((one) => isShaped(one.type))
        .map((one) => ({
          name: `${call.id}.input.${one.name}`,
          plugin: call.plugin,
          label: one.label,
          description: `What ${call.id} takes as ${one.name}.`,
          type: one.type,
          source,
          of: call.label,
        })),
    ]),
    ...catalog.stores.flatMap(rowsOf),
  ]
  const byName = new Map<string, CatalogSchema>()
  for (const one of all) if (!byName.has(one.name)) byName.set(one.name, one)
  return [...byName.values()]
}

// ——— Where they are used ———

/** The copies in `type` and where each is; what a copy holds came with it, and is not told apart. */
const copiesIn = (
  type: FieldType,
  at: string,
): ReadonlyArray<{ readonly at: string; readonly type: FieldType }> => {
  if (copiedFrom(type) !== null) return [{ at, type }]
  if (isListType(type)) return copiesIn(type.list, `${at}[]`)
  if (!isRecordType(type)) return []
  return Object.entries((type as RecordType).record).flatMap(([name, field]) =>
    copiesIn(field, at === "" ? name : `${at}.${name}`),
  )
}

/** A copy of a schema in something of mine. */
export interface SchemaUse {
  /** What holds it, once per holder: an action, another schema, or a variable. */
  readonly key: string
  readonly holder:
    | { readonly _tag: "Action"; readonly subject: Subject }
    | { readonly _tag: "Schema"; readonly name: string }
    | { readonly _tag: "Variable"; readonly name: string }
  readonly label: Text
  /** Where I edit it; `null` when it has no page. */
  readonly href: string | null
  readonly side: "input" | "output" | "field"
  /** `findings`, `report.items[]`; empty for the whole of a schema. */
  readonly at: string
  readonly state: CopyState
}

/**
 * Every copy of the named schemas in the actions listed now, in the schemas registered and in the
 * variables of the project, by the name of the schema copied. One in a draft, or in a question a workflow asks, is not in the
 * catalog: it is not told.
 */
export const schemaUsesOf = (
  catalog: Pick<
    CatalogSnapshot,
    "schemas" | "functions" | "operations" | "targetKinds" | "stores" | "launchables" | "variables"
  >,
): ReadonlyMap<string, ReadonlyArray<SchemaUse>> => {
  const schemas = namedSchemasOf(catalog)
  const uses = new Map<string, Array<SchemaUse>>()
  const add = (type: FieldType, at: string, use: Omit<SchemaUse, "at" | "state">) => {
    for (const copy of copiesIn(type, at)) {
      const name = copiedFrom(copy.type)
      const state = copyStateOf(copy.type, schemas)
      if (name === null || state === null) continue
      uses.set(name, [...(uses.get(name) ?? []), { ...use, at: copy.at, state }])
    }
  }
  const ofAction = (action: Launchable) => {
    const base = {
      key: subjectKey(action.subject),
      holder: { _tag: "Action", subject: action.subject },
      label: action.label,
      href: action.editor ?? null,
    } as const
    const each = (specs: ReadonlyArray<InputSpec | OutputSpec>, side: "input" | "output") => {
      for (const spec of specs) add(spec.type, spec.name, { ...base, side })
    }
    each(action.inputs, "input")
    each(action.outputs, "output")
  }
  for (const action of catalog.launchables) ofAction(action)
  for (const schema of catalog.schemas) {
    add(schema.type, "", {
      key: `schema:${schema.name}`,
      holder: { _tag: "Schema", name: schema.name },
      label: schema.label,
      href: schema.href ?? null,
      side: "field",
    })
  }
  for (const { name, type } of catalog.variables) {
    add(type, "", {
      key: `variable:${name}`,
      holder: { _tag: "Variable", name },
      label: literal(name),
      href: variableRoute(name),
      side: "field",
    })
  }
  return uses
}
