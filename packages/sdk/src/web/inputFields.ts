import {
  type InputSpec,
  isFileType,
  isListType,
  isRecordType,
  literal,
  type ScalarType,
} from "../contracts/index.ts"
import type { FieldDescriptor } from "../ui/index.ts"

/**
 * The control of each `FieldType` of an action's inputs, as the launch dialog draws them and as a
 * plugin's own form (a step's given values) draws them too: one place, so that an input looks the
 * same wherever it is typed. Pure.
 */

const TEXT_KIND: Readonly<Record<string, "text" | "url" | "branch">> = {
  string: "text",
  url: "url",
  branch: "branch",
  path: "text",
  date: "text",
}

const choiceOptions = (choices: ReadonlyArray<string>, labels: InputSpec["choiceLabels"]) =>
  choices.map((value) => ({ value, label: labels?.[value] ?? literal(value) }))

type Base = Omit<FieldDescriptor, "kind">

const scalarField = (base: Base, type: ScalarType, spec: InputSpec): FieldDescriptor => {
  if (typeof type === "object") {
    return "choice" in type
      ? { ...base, kind: "select", options: choiceOptions(type.choice, spec.choiceLabels) }
      : { ...base, kind: "text" }
  }
  if (type === "number") return { ...base, kind: "number" }
  if (type === "boolean") return { ...base, kind: "toggle" }
  if (type === "markdown") return { ...base, kind: "markdown" }
  if (type === "text" || spec.multiline === true) return { ...base, kind: "multiline" }
  return { ...base, kind: TEXT_KIND[type] ?? "text" }
}

const listField = (base: Base, item: ScalarType, spec: InputSpec): FieldDescriptor =>
  typeof item === "object" && "choice" in item
    ? { ...base, kind: "pick", options: choiceOptions(item.choice, spec.choiceLabels), many: true }
    : { ...base, kind: "list", item: item === "branch" ? "branch" : "text" }

/**
 * The field of each input that has a control: its name, label, help and whether it is required,
 * and the control of its type (a `choice` a select, a list of choices a checklist, a list a row
 * of chips, `text` a text area…). A record, a file or a list of records has no control here: a
 * run's step or an operation gives it. Where a value comes from, its group and whether it is
 * missing are the caller's (the launch dialog adds them from its plan).
 */
export const inputFieldsOf = (specs: ReadonlyArray<InputSpec>): ReadonlyArray<FieldDescriptor> =>
  specs.flatMap((spec): ReadonlyArray<FieldDescriptor> => {
    const type = spec.type
    if (isRecordType(type) || isFileType(type)) return []
    const base: Base = {
      name: spec.name,
      label: spec.label,
      ...(spec.help === undefined ? {} : { help: spec.help }),
      required: spec.required !== false,
    }
    if (!isListType(type)) return [scalarField(base, type, spec)]
    const item = type.list
    return isRecordType(item) ? [] : [listField(base, item, spec)]
  })
