import {
  type FieldType,
  isListType,
  isRecordType,
  readJsonText,
  type Value,
  type VariableDocument,
  valueIssues,
  variableContent,
} from "@daive/sdk/contracts"

/** What the editor holds of a variable. */
export interface Draft {
  readonly document: VariableDocument
  /** What is on disk, or what a new one started from: with the document alike, nothing to save. */
  readonly saved: VariableDocument
  /** The name it has on disk; `null` for a new one. */
  readonly previous: string | null
  /** The digest of the file it was read from. */
  readonly base: string | null
  /** The value as I write it by hand, laid out as I did; `null` when I did not. */
  readonly text: string | null
}

/** A new variable: a list of texts, what most are. */
export const draftOfNew = (): Draft => {
  const document: VariableDocument = {
    version: 1,
    name: "",
    description: "",
    type: { list: "string" },
    value: [],
  }
  return { document, saved: document, previous: null, base: null, text: null }
}

export const draftOfSaved = (document: VariableDocument, name: string, digest: string): Draft => ({
  document,
  saved: document,
  previous: name,
  base: digest,
  text: null,
})

/** What a document says, the order of its fields included, to compare. */
const saidBy = (document: VariableDocument): string =>
  JSON.stringify([document.name, document.description, document.type, document.value])

/** What I wrote by hand is not JSON yet: it is not in the document, and a save would leave it out. */
export const isUnread = ({ text }: Draft): boolean =>
  text !== null && readJsonText(text)._tag !== "Json"

export const isDirty = (draft: Draft): boolean =>
  isUnread(draft) || saidBy(draft.document) !== saidBy(draft.saved)

/** Whether its type or its value is no longer what is saved: what uses it reads something else. */
export const readsOtherwise = ({ document, saved }: Draft): boolean =>
  variableContent(document) !== variableContent(saved)

/** Its name as typed: a space or a dash gives a capital to the letter after it (`backendDevs`). */
export const typedName = (typed: string): string =>
  typed
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[\s-]+(.)/g, (_all, next: string) => next.toUpperCase())
    .replace(/[^A-Za-z0-9_\s-]/g, "")
    .slice(0, 40)

export const setName = (draft: Draft, name: string): Draft => ({
  ...draft,
  document: { ...draft.document, name },
})

export const setDescription = (draft: Draft, description: string): Draft => ({
  ...draft,
  document: { ...draft.document, description },
})

/** The value given field by field. */
export const setValue = (draft: Draft, value: Value): Draft => ({
  ...draft,
  document: { ...draft.document, value },
  text: null,
})

/** The value written by hand: taken as soon as it is JSON, what is wrong in it told beside. */
export const setText = (draft: Draft, text: string): Draft => {
  const read = readJsonText(text)
  return {
    ...draft,
    text,
    document: read._tag === "Json" ? { ...draft.document, value: read.value } : draft.document,
  }
}

/** The value as JSON: as I wrote it, else laid out. */
export const textOfValue = ({ text, document }: Draft): string =>
  text ?? JSON.stringify(document.value, null, 2)

/** Another type, the value following it as far as it can (`fitted`). */
export const setType = (draft: Draft, type: FieldType): Draft => ({
  ...draft,
  document: {
    ...draft.document,
    type,
    value: fitted(draft.document.type, type, draft.document.value),
  },
  // Not JSON yet: it is still mine to fix, whatever the type.
  text: isUnread(draft) ? draft.text : null,
})

/** The value a type starts with: nothing given, but where a control already says something. */
const startOf = (type: FieldType): Value =>
  type === "boolean" ? false : isListType(type) ? [] : null

const isObject = (value: Value): value is { readonly [name: string]: Value } =>
  typeof value === "object" && value !== null && !Array.isArray(value)

/**
 * `value`, given for the type `from`, made to fit `to`: a renamed field keeps its value, one that
 * went takes it along, one value becomes a list of it and back. What cannot follow starts again.
 */
export const fitted = (from: FieldType, to: FieldType, value: Value): Value => {
  if (value === null) return startOf(to)
  if (JSON.stringify(from) === JSON.stringify(to)) return value
  if (isListType(to)) {
    const items = isListType(from) && Array.isArray(value) ? value : [value]
    const of = isListType(from) ? from.list : from
    return items.flatMap((one) => {
      const item = fitted(of, to.list, one)
      return item === null ? [] : [item]
    })
  }
  if (isListType(from)) {
    const [first] = Array.isArray(value) ? value : []
    return first === undefined ? startOf(to) : fitted(from.list, to, first)
  }
  if (isRecordType(to)) {
    if (!isRecordType(from) || !isObject(value)) return startOf(to)
    const [before, now] = [Object.keys(from.record), Object.keys(to.record)]
    return Object.fromEntries(
      Object.entries(to.record).flatMap(([name, type], index) => {
        // As many fields, one of another name at the same place: it was renamed.
        const old = before[index]
        const was = Object.hasOwn(from.record, name)
          ? name
          : before.length === now.length && old !== undefined && !now.includes(old)
            ? old
            : null
        const type0 = was === null ? undefined : from.record[was]
        const held = was === null || type0 === undefined ? undefined : value[was]
        if (type0 === undefined || held === undefined) return []
        const next = fitted(type0, type, held)
        return next === null ? [] : [[name, next] as const]
      }),
    )
  }
  if (valueIssues(to, value).length === 0) return value
  const written = typeof value === "number" || typeof value === "boolean" ? String(value) : null
  return written !== null && valueIssues(to, written).length === 0 ? written : startOf(to)
}
