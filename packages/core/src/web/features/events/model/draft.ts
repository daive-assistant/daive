import {
  CUSTOM_EVENT_NAME,
  type CustomEventDocument,
  detached,
  type EventKind,
  type FieldType,
  type RecordType,
  schemaOfType,
} from "@daive/sdk/contracts"

/** What the editor holds of an event. */
export interface Draft {
  readonly document: CustomEventDocument
  /** What is on disk, or what a new one started from: with the document alike, nothing to save. */
  readonly saved: CustomEventDocument
  /** The name it has on disk; `null` for a new one. */
  readonly previous: string | null
  /** The digest of the file it was read from. */
  readonly base: string | null
  readonly nameFollowsLabel: boolean
}

/** The data of a kind of event, as the type it is. */
const recordOf = ({ record, required, about }: EventKind["data"]): RecordType => ({
  record,
  ...(required === undefined ? {} : { required }),
  ...(about === undefined ? {} : { about }),
})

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

export const emptyDocument = (): CustomEventDocument => ({
  version: 1,
  name: "",
  label: "",
  description: "",
  data: { record: {} },
})

const follows = ({ name, label }: CustomEventDocument): boolean =>
  name === "" || name === nameOf(label)

/** A new event, not on disk yet. */
export const draftOfNew = (document: CustomEventDocument = emptyDocument()): Draft => ({
  document,
  saved: document,
  previous: null,
  base: null,
  nameFollowsLabel: follows(document),
})

/** A draft as its file says it now. */
export const draftOfFile = (document: CustomEventDocument, digest: string): Draft => ({
  ...draftOfNew(document),
  base: digest,
})

/** An event of mine as its file says it: its name changes only when I change it. */
export const draftOfSaved = (
  document: CustomEventDocument,
  name: string,
  digest: string,
): Draft => ({
  document,
  saved: document,
  previous: name,
  base: digest,
  nameFollowsLabel: false,
})

/** What a document says, the order of its fields included, to compare. */
export const saidBy = ({ name, label, description, data }: CustomEventDocument): string =>
  JSON.stringify([name, label, description, schemaOfType(data)])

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

export const setData = (draft: Draft, data: FieldType): Draft => ({
  ...draft,
  document: { ...draft.document, data },
})

/** An event of mine made from another: its data becomes its own, under a name nobody has. */
export const duplicateOf = (
  source: Pick<EventKind, "name" | "description" | "data">,
  label: string,
  taken: ReadonlySet<string>,
): CustomEventDocument => {
  const wished = nameOf(label) || nameOf(source.name)
  const stem = CUSTOM_EVENT_NAME.test(wished) ? wished : "event"
  let name = stem
  for (let n = 2; taken.has(name); n += 1) {
    name = `${stem.slice(0, MAX_NAME - `_${n}`.length)}_${n}`
  }
  return {
    version: 1,
    name,
    label,
    description: source.description,
    data: detached(recordOf(source.data)),
  }
}
