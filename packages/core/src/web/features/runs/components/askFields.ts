import {
  type AskForm,
  type InputSpec,
  isFileType,
  isListType,
  isRecordType,
  literal,
  type ScalarType,
  type Value,
} from "@daive/sdk/contracts"
import type { FieldDescriptor } from "@daive/sdk/ui"

/** The most choices a digit picks (`1` … `9`). */
export const DIGIT_CHOICES = 9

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
  if (type === "url" || type === "branch") return { ...base, kind: type }
  return { ...base, kind: "text" }
}

/**
 * The fields of a question (`AskForm.fields`), as the card draws them: a scalar or a list of
 * scalars; a record or a file has no form here.
 */
export const askFieldsOf = (specs: ReadonlyArray<InputSpec>): ReadonlyArray<FieldDescriptor> =>
  specs.flatMap((spec): ReadonlyArray<FieldDescriptor> => {
    const type = spec.type
    if (isRecordType(type) || isFileType(type)) return []
    const base: Base = {
      name: spec.name,
      label: spec.label,
      required: spec.required !== false,
      ...(spec.help === undefined ? {} : { help: spec.help }),
    }
    if (!isListType(type)) return [scalarField(base, type, spec)]
    const item = type.list
    if (isRecordType(item)) return []
    if (typeof item === "object" && "choice" in item) {
      return [
        {
          ...base,
          kind: "pick",
          options: choiceOptions(item.choice, spec.choiceLabels),
          many: true,
        },
      ]
    }
    return [{ ...base, kind: "list", item: item === "branch" ? "branch" : "text" }]
  })

/** The values the card starts from: each field's default. */
export const askDefaultsOf = (form: AskForm): Readonly<Record<string, unknown>> =>
  Object.fromEntries(
    form.fields.flatMap((field) =>
      field.default === undefined ? [] : [[field.name, field.default] as const],
    ),
  )

/**
 * What the card sends of what I typed: the fields of the form only, an empty one left out (its
 * default then holds, and the server says when it was required).
 */
export const askValuesOf = (
  form: AskForm,
  typed: Readonly<Record<string, unknown>>,
): Readonly<Record<string, Value>> =>
  Object.fromEntries(
    form.fields.flatMap((field) => {
      const value = typed[field.name]
      if (value === undefined || value === null || value === "") return []
      return [[field.name, value as Value] as const]
    }),
  )

/** The choice a digit key picks: `1` the first, … `9` the ninth; else `null`. */
export const choiceOfKey = (form: AskForm, key: string): string | null => {
  if (!/^[1-9]$/.test(key)) return null
  const index = Number(key) - 1
  return index < DIGIT_CHOICES ? (form.choices[index]?.name ?? null) : null
}
