import {
  type DeclaredField,
  type DeclaredStore,
  entityKindOf,
  StoreMessages,
  type Text,
} from "@daive/sdk/contracts"
import { stableJson } from "./rows.ts"

/**
 * A plugin's declaration of its store, as the domain reads it: the shape of the SDK's `StoreSpec`,
 * which a `domain/` file does not import. What the SDK decodes is given here as it is.
 */
export type FieldDeclaration =
  | "string"
  | "number"
  | "boolean"
  | "string[]"
  | { readonly ref: string; readonly owner?: true }

export interface KindDeclaration {
  readonly id: "string" | "number"
  readonly fields: Readonly<Record<string, FieldDeclaration>>
  readonly indexes?: ReadonlyArray<string>
  readonly lazy?: ReadonlyArray<string>
  readonly keyField?: string
  readonly labelField?: string
}

export interface SourceDeclaration {
  readonly label: Text
  readonly kinds: ReadonlyArray<string>
}

export interface ChannelDeclaration {
  readonly label: Text
  readonly sources: ReadonlyArray<string>
}

export interface StoreDeclaration {
  readonly version?: number
  readonly kinds: Readonly<Record<string, KindDeclaration>>
  readonly sources: Readonly<Record<string, SourceDeclaration>>
  readonly channels?: Readonly<Record<string, ChannelDeclaration>>
}

/** What may name a kind, a data source or a channel, and a field or a value read on demand: the SDK's. */
export interface NamePatterns {
  readonly name: RegExp
  readonly field: RegExp
}

/** A kind, once its declaration is checked. */
export interface KindSchema {
  readonly name: string
  readonly id: "string" | "number"
  readonly fields: Readonly<Record<string, FieldDeclaration>>
  /** The field that holds its owner's id, and its owner's kind; `null` when no kind owns it. */
  readonly owner: { readonly field: string; readonly kind: string } | null
  /** The kinds it owns, in the order they were declared. */
  readonly owns: ReadonlyArray<string>
  /** The fields a query is narrowed by, each once. */
  readonly indexes: ReadonlyArray<string>
  /** The values read on demand, each once. */
  readonly lazy: ReadonlyArray<string>
  /** The field a relation keeps of a row, and the one it is called by, when it says them. */
  readonly identity: Pick<KindDeclaration, "keyField" | "labelField">
}

/** A data source, once its declaration is checked. */
export interface SourceSchema {
  readonly name: string
  readonly label: Text
  /** The kinds it gives at the top of a batch, each once: none of them is owned. */
  readonly kinds: ReadonlyArray<string>
}

/** A channel, once its declaration is checked. */
export interface ChannelSchema {
  readonly name: string
  readonly label: Text
  /** The data sources it speaks for, each once. */
  readonly sources: ReadonlyArray<string>
}

/** A store, once its declaration is checked: what the writes and the reads go by. */
export interface StoreSchema {
  /** By name, in the order they were declared. */
  readonly kinds: ReadonlyMap<string, KindSchema>
  readonly sources: ReadonlyMap<string, SourceSchema>
  readonly channels: ReadonlyMap<string, ChannelSchema>
}

/** A store that declares nothing: what a plugin without one has. */
export const EMPTY_SCHEMA: StoreSchema = {
  kinds: new Map(),
  sources: new Map(),
  channels: new Map(),
}

const isRef = (field: FieldDeclaration): field is { readonly ref: string; readonly owner?: true } =>
  typeof field === "object"

/** What `spec` says its rows are known by and called by. */
const identityIn = ({ keyField, labelField }: KindDeclaration): KindSchema["identity"] => ({
  ...(keyField === undefined ? {} : { keyField }),
  ...(labelField === undefined ? {} : { labelField }),
})

const unique = (names: ReadonlyArray<string>): ReadonlyArray<string> => [...new Set(names)]

/**
 * The store `declaration` declares, or every reason it is not one, in the order of the
 * declaration: a name that cannot be one, a reference or an index to something not declared, more
 * than one level of ownership, a key or a label that is no field of one text or number, a data source that lists what is not a kind or what is owned, a
 * channel that speaks for what is not a data source. Pure.
 */
export const checkStore = (
  declaration: StoreDeclaration,
  patterns: NamePatterns,
):
  | { readonly _tag: "Checked"; readonly schema: StoreSchema }
  | { readonly _tag: "Refused"; readonly problems: ReadonlyArray<Text> } => {
  const problems: Array<Text> = []
  const declared = Object.entries(declaration.kinds)
  const ownerOf = new Map<string, { readonly field: string; readonly kind: string }>()

  for (const [kind, spec] of declared) {
    if (!patterns.name.test(kind)) {
      problems.push(StoreMessages.text("declaration.name", { name: kind }))
    }
    const owners: Array<{ readonly field: string; readonly kind: string }> = []
    for (const [field, type] of Object.entries(spec.fields)) {
      if (!patterns.field.test(field)) {
        problems.push(StoreMessages.text("declaration.fieldName", { kind, name: field }))
      }
      if (!isRef(type)) continue
      if (!Object.hasOwn(declaration.kinds, type.ref)) {
        problems.push(StoreMessages.text("declaration.unknownRef", { kind, field, ref: type.ref }))
      } else if (type.owner === true) {
        owners.push({ field, kind: type.ref })
      }
    }
    if (owners.length > 1) problems.push(StoreMessages.text("declaration.owners", { kind }))
    const [owner] = owners
    if (owner !== undefined) ownerOf.set(kind, owner)
    for (const name of spec.indexes ?? []) {
      if (!Object.hasOwn(spec.fields, name)) {
        problems.push(StoreMessages.text("declaration.unknownIndex", { kind, name }))
      }
    }
    for (const name of Object.values(identityIn(spec))) {
      const type = Object.hasOwn(spec.fields, name) ? spec.fields[name] : undefined
      if (type !== "string" && type !== "number") {
        problems.push(StoreMessages.text("declaration.identity", { kind, name }))
      }
    }
    for (const name of spec.lazy ?? []) {
      if (Object.hasOwn(spec.fields, name)) {
        problems.push(StoreMessages.text("declaration.lazyIsField", { kind, name }))
      } else if (!patterns.field.test(name)) {
        problems.push(StoreMessages.text("declaration.fieldName", { kind, name }))
      }
    }
  }

  // One level: a kind that is owned owns nothing, itself included.
  for (const [kind, owner] of ownerOf) {
    if (ownerOf.has(owner.kind)) {
      problems.push(StoreMessages.text("declaration.ownerOwned", { kind, owner: owner.kind }))
    }
  }

  for (const [source, spec] of Object.entries(declaration.sources)) {
    if (!patterns.name.test(source)) {
      problems.push(StoreMessages.text("declaration.name", { name: source }))
    }
    for (const kind of spec.kinds) {
      if (!Object.hasOwn(declaration.kinds, kind)) {
        problems.push(StoreMessages.text("declaration.unknownSourceKind", { source, kind }))
      } else if (ownerOf.has(kind)) {
        problems.push(
          StoreMessages.text("declaration.ownedSourceKind", {
            source,
            kind,
            owner: ownerOf.get(kind)?.kind ?? "",
          }),
        )
      }
    }
  }

  const spoken = Object.entries(declaration.channels ?? {})
  for (const [channel, spec] of spoken) {
    if (!patterns.name.test(channel)) {
      problems.push(StoreMessages.text("declaration.name", { name: channel }))
    }
    for (const source of spec.sources) {
      if (!Object.hasOwn(declaration.sources, source)) {
        problems.push(StoreMessages.text("declaration.unknownChannelSource", { channel, source }))
      }
    }
  }

  if (problems.length > 0) return { _tag: "Refused", problems }

  const kinds = new Map<string, KindSchema>(
    declared.map(([name, spec]) => [
      name,
      {
        name,
        id: spec.id,
        fields: spec.fields,
        owner: ownerOf.get(name) ?? null,
        owns: declared.flatMap(([other]) => (ownerOf.get(other)?.kind === name ? [other] : [])),
        indexes: unique(spec.indexes ?? []),
        lazy: unique(spec.lazy ?? []),
        identity: identityIn(spec),
      },
    ]),
  )
  const sources = new Map<string, SourceSchema>(
    Object.entries(declaration.sources).map(([name, spec]) => [
      name,
      { name, label: spec.label, kinds: unique(spec.kinds) },
    ]),
  )
  const channels = new Map<string, ChannelSchema>(
    spoken.map(([name, spec]) => [
      name,
      { name, label: spec.label, sources: unique(spec.sources) },
    ]),
  )
  return { _tag: "Checked", schema: { kinds, sources, channels } }
}

/**
 * The store of the plugin `owner` as the rest of Daive reads of it: whole names, the fields with
 * their types, none of what is read on demand. Pure.
 */
export const declaredStoreOf = (owner: string, schema: StoreSchema): DeclaredStore => {
  const whole = (name: string) => entityKindOf(owner, name)
  const fieldOf = (field: FieldDeclaration): DeclaredField =>
    isRef(field) ? { ...field, ref: whole(field.ref) } : field
  return {
    plugin: owner,
    kinds: [...schema.kinds.values()].map((kind) => ({
      kind: whole(kind.name),
      id: kind.id,
      fields: Object.fromEntries(
        Object.entries(kind.fields).map(([name, field]) => [name, fieldOf(field)]),
      ),
      ...kind.identity,
    })),
    sources: [...schema.sources.values()].map((source) => ({
      source: whole(source.name),
      label: source.label,
      kinds: source.kinds.map(whole),
    })),
  }
}

/**
 * What of a declaration decides how rows are kept, as one text: two declarations that give the
 * same text keep their rows the same way, so what one wrote the other reads. Its digest is the
 * store's fingerprint. A data source's label is not in it, nor a channel, nor the key and the label
 * of a kind: none changes anything of the rows. Pure.
 */
export const fingerprintTextOf = (declaration: StoreDeclaration): string =>
  stableJson({
    version: declaration.version ?? 0,
    kinds: Object.fromEntries(
      Object.entries(declaration.kinds).map(([name, spec]) => [
        name,
        {
          id: spec.id,
          fields: spec.fields,
          indexes: [...unique(spec.indexes ?? [])].sort(),
          lazy: [...unique(spec.lazy ?? [])].sort(),
        },
      ]),
    ),
    sources: Object.fromEntries(
      Object.entries(declaration.sources).map(([name, spec]) => [
        name,
        [...unique(spec.kinds)].sort(),
      ]),
    ),
  })
