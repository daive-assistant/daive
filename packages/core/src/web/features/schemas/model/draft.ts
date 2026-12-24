import {
  detached,
  type FieldType,
  isRecordType,
  type NamedSchema,
  SCHEMA_NAME,
  type SchemaDocument,
  schemaOfType,
} from "@daive/sdk/contracts"

/** What the editor holds of a schema. */
export interface Draft {
  readonly document: SchemaDocument
  /** What is on disk, or what a new one started from: with the document alike, nothing to save. */
  readonly saved: SchemaDocument
  /** The name it has on disk; `null` for a new one. */
  readonly previous: string | null
  /** The digest of the file it was read from. */
  readonly base: string | null
  readonly nameFollowsLabel: boolean
}

const MAX_NAME = 40

/** The name a label gives: `Review finding` is `review_finding`; empty when it has no letter. */
export const nameOf = (label: string): string =>
  label
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^[^a-z]+/, "")
    .slice(0, MAX_NAME)
    .replace(/_+$/, "")

export const emptyDocument = (): SchemaDocument => ({
  version: 1,
  name: "",
  label: "",
  description: "",
  schema: { record: {} },
})

const follows = ({ name, label }: SchemaDocument): boolean => name === "" || name === nameOf(label)

/** A new schema, not on disk yet. */
export const draftOfNew = (document: SchemaDocument = emptyDocument()): Draft => ({
  document,
  saved: document,
  previous: null,
  base: null,
  nameFollowsLabel: follows(document),
})

/** A draft as its file says it now. */
export const draftOfFile = (document: SchemaDocument, digest: string): Draft => ({
  ...draftOfNew(document),
  base: digest,
})

/** A schema of mine as its file says it: its name changes only when I change it. */
export const draftOfSaved = (document: SchemaDocument, name: string, digest: string): Draft => ({
  document,
  saved: document,
  previous: name,
  base: digest,
  nameFollowsLabel: false,
})

/** What a document says, the order of its fields included, to compare. */
export const saidBy = (document: SchemaDocument): string => {
  const { name, label, description, schema, keyField, labelField } = document
  return JSON.stringify([
    name,
    label,
    description,
    schemaOfType(schema),
    keyField ?? null,
    labelField ?? null,
  ])
}

export const isDirty = (draft: Draft): boolean => saidBy(draft.document) !== saidBy(draft.saved)

/** Its label; the name follows it until I type one. */
export const setLabel = (draft: Draft, label: string): Draft => ({
  ...draft,
  document: {
    ...draft.document,
    label,
    ...(draft.nameFollowsLabel ? { name: nameOf(label) } : {}),
  },
})

/** Its name as typed, spaces and dashes as `_`; emptied on a new one, it follows the label again. */
export const setName = (draft: Draft, typed: string): Draft => {
  const name = typed.toLowerCase().replace(/[\s-]/g, "_")
  return name === "" && draft.previous === null
    ? {
        ...draft,
        document: { ...draft.document, name: nameOf(draft.document.label) },
        nameFollowsLabel: true,
      }
    : { ...draft, document: { ...draft.document, name }, nameFollowsLabel: false }
}

export const setDescription = (draft: Draft, description: string): Draft => ({
  ...draft,
  document: { ...draft.document, description },
})

/** The field that is `role` of `document`; `null`: Daive's own id, or the label it finds. */
const withField = (
  document: SchemaDocument,
  role: "keyField" | "labelField",
  field: string | null,
): SchemaDocument => {
  const { [role]: _was, ...rest } = document
  return field === null ? rest : { ...rest, [role]: field }
}

export const setKeyField = (draft: Draft, field: string | null): Draft => ({
  ...draft,
  document: withField(draft.document, "keyField", field),
})

export const setLabelField = (draft: Draft, field: string | null): Draft => ({
  ...draft,
  document: withField(draft.document, "labelField", field),
})

/** What `field` of `before` is called in `after`: itself, or its new name when it was renamed. */
const followed = (before: FieldType, after: FieldType, field: string): string | null => {
  if (!isRecordType(before) || !isRecordType(after)) return null
  if (Object.hasOwn(after.record, field)) return field
  const [was, is] = [Object.keys(before.record), Object.keys(after.record)]
  const renamed = is[was.indexOf(field)]
  return was.length === is.length && renamed !== undefined && !was.includes(renamed)
    ? renamed
    : null
}

/** Its shape; its key and its label follow a field I rename, and go with one I remove. */
export const setSchema = (draft: Draft, schema: FieldType): Draft => {
  const { document } = draft
  let next: SchemaDocument = { ...document, schema }
  for (const role of ["keyField", "labelField"] as const) {
    const field = document[role]
    if (field !== undefined) {
      next = withField(next, role, followed(document.schema, schema, field))
    }
  }
  return { ...draft, document: next }
}

/** A schema of mine made from another: its type becomes its own, under a name nobody has. */
export const duplicateOf = (
  source: Pick<NamedSchema, "name" | "description" | "type" | "keyField" | "labelField">,
  label: string,
  taken: ReadonlySet<string>,
): SchemaDocument => {
  const wished = nameOf(label) || nameOf(source.name)
  const stem = SCHEMA_NAME.test(wished) ? wished : "schema"
  let name = stem
  for (let n = 2; taken.has(name); n += 1) {
    name = `${stem.slice(0, MAX_NAME - `_${n}`.length)}_${n}`
  }
  return {
    version: 1,
    name,
    label,
    description: source.description,
    schema: detached(source.type),
    ...(source.keyField === undefined ? {} : { keyField: source.keyField }),
    ...(source.labelField === undefined ? {} : { labelField: source.labelField }),
  }
}
