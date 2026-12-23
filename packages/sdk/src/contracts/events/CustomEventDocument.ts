import { Schema } from "effect"
import type { InputSpec } from "../actions/Specs.ts"
import { WrittenSchema } from "../schemas/SchemaDocument.ts"
import { isFileType, isRecordType, isRequiredField, someType } from "../values/FieldType.ts"
import { type Issue, issueOf } from "../values/Issue.ts"
import { issueWords } from "../values/issueWords.ts"
import { literal } from "../values/Text.ts"
import { valueIssues } from "../values/Value.ts"
import { CustomEventsMessages } from "./customMessages.ts"
import { CUSTOM_OWNER, customEventName, type EventData, type EventKind } from "./Event.ts"

/** An event of mine, as its file holds it (`<project>/events/<name>.json`, in git). */
export const CustomEventDocument = Schema.Struct({
  version: Schema.Literal(1),
  /** Its key and file name, and the last part of its whole name (`custom.<name>`). */
  name: Schema.String,
  /** What the pickers of events show. */
  label: Schema.String,
  /** One sentence of when it happens; may be empty. Claude reads it. */
  description: Schema.String,
  /** What is said each time it happens: an object, with no field when its name says it all. */
  data: WrittenSchema,
})
export type CustomEventDocument = typeof CustomEventDocument.Type

/** What the name of an event of mine may be. */
export const CUSTOM_EVENT_NAME = /^[a-z][a-z0-9_]{0,39}$/

/** The page of my event `name` (its file's name, not its whole one). */
export const customEventRoute = (name: string): string => `/events/mine/${encodeURIComponent(name)}`

const encodeDocument = Schema.encodeSync(CustomEventDocument)

/** The text of an event's file, as Daive writes it. */
export const customEventFileText = (document: CustomEventDocument): string =>
  `${JSON.stringify(encodeDocument(document), null, 2)}\n`

const decodeText = Schema.decodeUnknownResult(Schema.fromJsonString(CustomEventDocument))

/** The event the text of a file holds, or why it does not read. */
export const readCustomEventFile = (text: string) => decodeText(text)

/**
 * What is wrong with an event by itself, each problem at its field (`name`, `label`, `data`). Pure:
 * the editor shows them as I type, the server refuses a save that has any.
 */
export const customEventIssues = (document: CustomEventDocument): ReadonlyArray<Issue> => {
  const found: Array<Issue> = []
  const add = (text: Parameters<typeof issueOf>[0], at: string) => found.push(issueOf(text, at))
  const { name, label, data } = document
  if (name === "") add(CustomEventsMessages.text("issue.nameEmpty"), "name")
  else if (!CUSTOM_EVENT_NAME.test(name))
    add(CustomEventsMessages.text("issue.nameInvalid"), "name")
  if (label.trim() === "") add(CustomEventsMessages.text("issue.labelEmpty"), "label")
  if (!isRecordType(data)) add(CustomEventsMessages.text("issue.shape"), "data")
  if (someType(data, isFileType)) add(CustomEventsMessages.text("issue.file"), "data")
  return found
}

/** The kind of event `document` declares; `null` when its data is no object. */
export const customEventKindOf = ({
  name,
  label,
  description,
  data,
}: CustomEventDocument): EventKind | null =>
  isRecordType(data)
    ? {
        name: customEventName(name),
        owner: CUSTOM_OWNER,
        label: literal(label),
        description,
        data: {
          record: data.record,
          ...(data.required === undefined ? {} : { required: data.required }),
          ...(data.about === undefined ? {} : { about: data.about }),
        },
        version: 1,
      }
    : null

/** The fields of `kind` as inputs, for the forms that ask for them: its data, field by field. */
export const eventInputSpecs = (kind: EventKind): ReadonlyArray<InputSpec> =>
  Object.entries(kind.data.record).map(([name, type]) => {
    const about = kind.data.about?.[name]
    return {
      name,
      type,
      label: literal(about?.label ?? name),
      ...(about?.description === undefined ? {} : { help: literal(about.description) }),
      required: isRequiredField(kind.data, name),
    }
  })

/**
 * What is wrong with `inputs` for an event of `kind`, each problem at its field: a value of the
 * wrong type, one that is missing, one the event does not have. Stricter than what records any
 * event: a field mistyped by a script or by Claude is told, never kept in silence.
 */
export const eventInputIssues = (kind: EventKind, inputs: EventData): ReadonlyArray<Issue> => {
  const fields = Object.keys(kind.data.record)
  return [
    ...valueIssues(kind.data, inputs),
    ...Object.keys(inputs)
      .filter((name) => !Object.hasOwn(kind.data.record, name))
      .map((name) =>
        issueOf(
          CustomEventsMessages.text("record.extraField", { fields: fields.join(", ") }),
          name,
        ),
      ),
  ]
}

/** `issues` in one line, in English: what a script's error and Claude read. */
export const eventInputWords = (issues: ReadonlyArray<Issue>): string =>
  issues.map((issue) => `${issue.at ?? "inputs"}: ${issueWords(issue)}`).join(" ")
