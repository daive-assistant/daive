// The named schemas of the catalog, and what refers to them. A type that uses a schema says its name
// (`named`) and follows it: what reads a file gives each reference the shape its schema has now
// (`followSchemas`), so that a schema I change changes everything that uses it at once. A file keeps
// the shape it was written with too: what a schema that is gone leaves, and what tells, once the
// schema changed, whether what uses it still fits (`seen`). Pure.

import { type Launchable, type Subject, subjectKey } from "../actions/Action.ts"
import type { InputSpec, OutputSpec } from "../actions/Specs.ts"
import type { DeclaredField, DeclaredStore } from "../store/Declared.ts"
import {
  depthOf,
  type FieldType,
  fieldsIn,
  isFileType,
  isListType,
  isRecordType,
  type RecordType,
  someType,
} from "../values/FieldType.ts"
import { canonicalJson } from "../values/fingerprint.ts"
import { literal, type Text } from "../values/Text.ts"
import { type TypeChange, typeChanges } from "../values/typeChanges.ts"
import { schemaOfType, TYPE_LIMITS } from "../values/typeSchema.ts"
import { variableRoute } from "../variables/ProjectVariable.ts"
import type { CatalogSnapshot } from "./CatalogRpcs.ts"
import type { NamedSchema } from "./NamedSchema.ts"

/** The types that may have a name, and refer to one that does. */
export type NameableType = Extract<
  FieldType,
  { readonly choice: unknown } | { readonly list: unknown } | { readonly record: unknown }
>

/** Whether `type` may have a name: an object, a list or a choice. */
export const isNameable = (type: FieldType): type is NameableType =>
  typeof type === "object" && !("target" in type)

/** The whole name of the schema `type` refers to; `null` for a type of its own. */
export const schemaOf = (type: FieldType): string | null =>
  isNameable(type) ? (type.named ?? null) : null

/** `type` as a type of its own: it no longer says which schema it is. */
export const detached = (type: FieldType): FieldType => {
  if (!isNameable(type)) return type
  const { named: _named, seen: _seen, ...own } = type
  return own as FieldType
}

/**
 * `type`, I say, is right with the schemas it refers to as they are now, whatever the depth: what it
 * was checked against goes.
 */
export const checkedType = (type: FieldType): FieldType => {
  if (!isNameable(type)) return type
  const { seen: _seen, ...rest } = type
  const now: FieldType = rest
  if (isListType(now)) return { ...now, list: checkedType(now.list) }
  if (!isRecordType(now)) return now
  return {
    ...now,
    record: Object.fromEntries(
      Object.entries(now.record).map(([name, field]) => [name, checkedType(field)]),
    ),
  }
}

/** A reference to `schema`, of its shape now: checked against it. */
export const referenceTo = ({ name, type }: Pick<NamedSchema, "name" | "type">): FieldType => {
  const now = checkedType(type)
  return isNameable(now) ? { ...now, named: name } : now
}

/** What changed in the schemas `type` refers to since what uses them was last checked. */
export const changesSeen = (type: FieldType): ReadonlyArray<TypeChange> =>
  referencesIn(type).flatMap(({ at, type: one }) =>
    isNameable(one) && one.seen !== undefined ? typeChanges(one.seen, detached(one), at) : [],
  )

type Schemas = ReadonlyArray<Pick<NamedSchema, "name" | "type">>

/** `type` with each reference of the shape of its schema in `schemas`; `within`: those it is in. */
const follow = (type: FieldType, schemas: Schemas, within: ReadonlyArray<string>): FieldType => {
  if (!isNameable(type)) return type
  const name = type.named
  if (name !== undefined) {
    const schema = within.includes(name) ? undefined : schemas.find((one) => one.name === name)
    if (schema === undefined || !isNameable(schema.type)) return type
    const now = detached(checkedType(follow(schema.type, schemas, [...within, name])))
    const seen = checkedType(type.seen ?? detached(type))
    const moved = typeChanges(seen, now).length > 0
    return isNameable(now) ? { ...now, named: name, ...(moved ? { seen } : {}) } : type
  }
  if (isListType(type)) return { ...type, list: follow(type.list, schemas, within) }
  if (!isRecordType(type)) return type
  return {
    ...type,
    record: Object.fromEntries(
      Object.entries(type.record).map(([one, field]) => [one, follow(field, schemas, within)]),
    ),
  }
}

/**
 * `type` with each schema it refers to as it is now, whatever the depth. A reference whose schema is
 * not there keeps the shape it has, and so does a type its schemas would make too large to be one
 * (`TYPE_LIMITS`), or one that would hold itself: `linkStateOf` tells them.
 */
export const followSchemas = (type: FieldType, schemas: Schemas): FieldType => {
  const next = follow(type, schemas, [])
  return depthOf(next) > TYPE_LIMITS.depth || fieldsIn(next) > TYPE_LIMITS.fields ? type : next
}

/** `specs` (inputs, or outputs) with each schema they refer to as it is now. */
export const followSpecs = <S extends { readonly type: FieldType }>(
  specs: ReadonlyArray<S>,
  schemas: Schemas,
): ReadonlyArray<S> => specs.map((one) => ({ ...one, type: followSchemas(one.type, schemas) }))

const said = (type: FieldType): string => canonicalJson(schemaOfType(detached(checkedType(type))))

/** How a reference stands: it `follows` its schema, could not (`behind`), or its schema is `gone`. */
export type LinkState = "follows" | "behind" | "gone"

/** How `type` stands to the schema it refers to; `null` for a type of its own. */
export const linkStateOf = (type: FieldType, schemas: Schemas): LinkState | null => {
  const name = schemaOf(type)
  if (name === null) return null
  const schema = schemas.find((one) => one.name === name)
  if (schema === undefined) return "gone"
  return said(followSchemas(schema.type, schemas)) === said(type) ? "follows" : "behind"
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
  return store.kinds.map(({ kind, id, fields, keyField, labelField }) => ({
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
    ...(keyField === undefined ? {} : { keyField }),
    ...(labelField === undefined ? {} : { labelField }),
    source: "row",
    of: null,
  }))
}

/**
 * Every named schema of `catalog`: those registered, then those its other declarations already
 * say, read from them: the inputs and outputs of the functions and operations that have a shape
 * (an object, a choice, a list of them), the fields of each kind of target, the rows of the stores.
 * The first of a name is kept, and each has the shape of now of the schemas it holds.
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
  const found = [...byName.values()]
  // A schema that holds others follows them too.
  return found.map((one) => ({ ...one, type: checkedType(followSchemas(one.type, found)) }))
}

// ——— Where they are used ———

/**
 * What the schemas `types` refer to say now, for those that changed since what holds the types was
 * last checked: what its digest takes in, so that a yes given to it as it was is asked again.
 */
export const movedIn = (types: ReadonlyArray<FieldType>): ReadonlyArray<string> =>
  types
    .flatMap((type) => referencesIn(type))
    .flatMap(({ type }) => (isNameable(type) && type.seen !== undefined ? [said(type)] : []))

/** The references in `type` and where each is; what its schema holds came with it: not told apart. */
export const referencesIn = (
  type: FieldType,
  at = "",
): ReadonlyArray<{ readonly at: string; readonly type: FieldType }> => {
  if (schemaOf(type) !== null) return [{ at, type }]
  if (isListType(type)) return referencesIn(type.list, `${at}[]`)
  if (!isRecordType(type)) return []
  return Object.entries((type as RecordType).record).flatMap(([name, field]) =>
    referencesIn(field, at === "" ? name : `${at}.${name}`),
  )
}

/** Whether what reads (an input) or gives (an output) values of a type still does after `changes`. */
export const stillFits = (side: "input" | "output", changes: ReadonlyArray<TypeChange>): boolean =>
  !changes.some(({ breaks }) => (side === "input" ? breaks.reads : breaks.gives))

/** A reference to a schema in something of mine. */
export interface SchemaUse {
  /** The whole name of the schema. */
  readonly schema: string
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
  readonly state: LinkState
  /** What changed in the schema since the action that holds it was last checked. */
  readonly changes: ReadonlyArray<TypeChange>
  /**
   * Whether the action still fits the schema: an input reads its values, an output gives them. A
   * schema only follows, and a variable whose value no longer fits says it as its own problem.
   */
  readonly fits: boolean
}

/**
 * Every reference to the named schemas in the actions listed now, in the schemas registered and in
 * the variables of the project, by the name of the schema. One in a draft, or in a question a
 * workflow asks, is not in the catalog: it is not told.
 */
export const schemaUsesOf = (
  catalog: Pick<
    CatalogSnapshot,
    "schemas" | "functions" | "operations" | "targetKinds" | "stores" | "launchables" | "variables"
  >,
): ReadonlyMap<string, ReadonlyArray<SchemaUse>> => {
  const schemas = namedSchemasOf(catalog)
  const uses = new Map<string, Array<SchemaUse>>()
  const add = (
    type: FieldType,
    at: string,
    use: Pick<SchemaUse, "key" | "holder" | "label" | "href" | "side">,
  ) => {
    for (const one of referencesIn(type, at)) {
      const schema = schemaOf(one.type)
      // An action, or a variable, is read with the shape of now; a schema, as its file holds it.
      const now = use.holder._tag === "Schema" ? followSchemas(one.type, schemas) : one.type
      const state = linkStateOf(now, schemas)
      if (schema === null || state === null) continue
      const changes = use.holder._tag === "Action" ? changesSeen(one.type) : []
      const fits = use.side === "field" || stillFits(use.side, changes)
      uses.set(schema, [
        ...(uses.get(schema) ?? []),
        { ...use, schema, at: one.at, state, changes, fits },
      ])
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

/** The uses that no longer fit their schema, by what holds them (`SchemaUse.key`). */
export const unfitUsesOf = (
  uses: ReadonlyMap<string, ReadonlyArray<SchemaUse>>,
): ReadonlyMap<string, ReadonlyArray<SchemaUse>> => {
  const unfit = new Map<string, Array<SchemaUse>>()
  for (const use of [...uses.values()].flat()) {
    if (!use.fits) unfit.set(use.key, [...(unfit.get(use.key) ?? []), use])
  }
  return unfit
}
