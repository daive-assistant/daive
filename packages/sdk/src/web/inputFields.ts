import {
  type FieldAbout,
  type FieldType,
  type InputSpec,
  isFileType,
  isListType,
  isRecordType,
  isRequiredField,
  isTextType,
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
  datetime: "text",
}

const choiceOptions = (choices: ReadonlyArray<string>, labels: InputSpec["choiceLabels"]) =>
  choices.map((value) => ({ value, label: labels?.[value] ?? literal(value) }))

type Base = Omit<FieldDescriptor, "kind">
type Looks = Pick<InputSpec, "multiline" | "choiceLabels">

const scalarField = (base: Base, type: ScalarType, looks: Looks): FieldDescriptor => {
  if (typeof type === "object") {
    return "choice" in type
      ? { ...base, kind: "select", options: choiceOptions(type.choice, looks.choiceLabels) }
      : { ...base, kind: "text" }
  }
  if (type === "number") return { ...base, kind: "number" }
  if (type === "integer") return { ...base, kind: "number", step: 1 }
  if (type === "boolean") return { ...base, kind: "toggle" }
  if (type === "markdown") return { ...base, kind: "markdown" }
  if (type === "text" || looks.multiline === true) return { ...base, kind: "multiline" }
  if (type === "datetime") {
    return { ...base, kind: "text", placeholder: literal("2026-12-11T10:42:00Z") }
  }
  return { ...base, kind: TEXT_KIND[type] ?? "text" }
}

/** A value that names something else than what is typed: a target by its reference, a file. */
const isHandle = (type: FieldType): boolean =>
  isFileType(type) || (typeof type === "object" && "target" in type)

/** The words of a field of an object: what the person says of it, else its name. */
const aboutBase = (name: string, about: FieldAbout | undefined, required: boolean): Base => ({
  name,
  label: literal(about?.label ?? name),
  ...(about?.description === undefined ? {} : { help: literal(about.description) }),
  required,
})

/** The control of a type inside another: what only the core reads from words is given as JSON. */
const insideField = (base: Base, type: FieldType): FieldDescriptor =>
  isHandle(type) ? { ...base, kind: "json" } : fieldOf(base, type, {})

const fieldOf = (base: Base, type: FieldType, looks: Looks): FieldDescriptor => {
  if (isRecordType(type)) {
    const fields = Object.entries(type.record)
    // Any object at all: nothing says which fields to draw.
    if (fields.length === 0) return { ...base, kind: "json" }
    return {
      ...base,
      kind: "object",
      fields: fields.map(([name, field]) =>
        insideField(aboutBase(name, type.about?.[name], isRequiredField(type, name)), field),
      ),
    }
  }
  if (!isListType(type)) return scalarField(base, type, looks)
  const item = type.list
  if (typeof item === "object" && "choice" in item) {
    return {
      ...base,
      kind: "pick",
      options: choiceOptions(item.choice, looks.choiceLabels),
      many: true,
    }
  }
  if (isTextType(item) || item === "date" || item === "datetime" || isTargetType(item)) {
    return { ...base, kind: "list", item: item === "branch" ? "branch" : "text" }
  }
  const { label, description } = type.item ?? {}
  return {
    ...base,
    kind: "array",
    item: insideField(
      {
        name: "item",
        label: label === undefined ? undefined : literal(label),
        ...(description === undefined ? {} : { help: literal(description) }),
        required: true,
      },
      item,
    ),
  }
}

const isTargetType = (type: FieldType): boolean => typeof type === "object" && "target" in type

/**
 * The field of each input that has a control: its name, label, help and whether it is required,
 * and the control of its type (a `choice` a select, a list of choices a checklist, a list of texts
 * a row of chips, another list its items one by one, an object its own fields, `text` a text
 * area…). A file has no control here: a run's step or an operation gives it. Where a value comes
 * from, its group and whether it is missing are the caller's (the launch dialog adds them from its
 * plan).
 */
export const inputFieldsOf = (specs: ReadonlyArray<InputSpec>): ReadonlyArray<FieldDescriptor> =>
  specs.flatMap((spec): ReadonlyArray<FieldDescriptor> => {
    if (isFileType(spec.type)) return []
    const base: Base = {
      name: spec.name,
      label: spec.label,
      ...(spec.help === undefined ? {} : { help: spec.help }),
      required: spec.required !== false,
    }
    return [fieldOf(base, spec.type, spec)]
  })
