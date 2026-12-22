import {
  bindingsWithInputRenamed,
  bindingsWithoutInput,
  checkValue,
  type FieldType,
  type InputSpec,
  isListType,
  isLiteral,
  isTextType,
  literal,
  type Value,
} from "@daive/sdk/contracts"
import { ANSWERED } from "../../shared/check.ts"
import { allSteps, type Step, type WorkflowDocument } from "../../shared/document.ts"
import {
  answerReadersOf,
  type Readers,
  readersOf,
  renameAnswer,
  renameReads,
} from "../../shared/refs.ts"
import { labelChoice, updateStep } from "./edit.ts"

/**
 * The fields I am asked: the workflow's inputs, on its Launch card, and the form of a question.
 * Both are `InputSpec`s, edited alike; each edit is a pure function from a document to the next,
 * and a name that changes takes with it whatever reads it. The outputs of the workflow are here
 * too: a name, and what it reads.
 */

/** Whose fields: the workflow's inputs (`null`), or the form of the question `<step>`. */
export type FormOf = string | null

export const fieldsOf = (document: WorkflowDocument, form: FormOf): ReadonlyArray<InputSpec> => {
  if (form === null) return document.inputs ?? []
  const step = allSteps(document.steps).find((one) => one.step.id === form)?.step
  return step?.kind === "ask" ? (step.fields ?? []) : []
}

/** The reference that reads the field `name`: `input.focus`, `ask.note`. */
export const fieldRef = (form: FormOf, name: string): string => `${form ?? "input"}.${name}`

const withFields = (
  document: WorkflowDocument,
  form: FormOf,
  fields: ReadonlyArray<InputSpec>,
): WorkflowDocument => {
  if (form === null) {
    const { inputs: _inputs, ...rest } = document
    return fields.length === 0 ? rest : { ...rest, inputs: fields }
  }
  return updateStep(document, form, (step) => {
    if (step.kind !== "ask") return step
    const { fields: _fields, ...rest } = step
    return fields.length === 0 ? rest : { ...rest, fields }
  })
}

// ——— Names ———

/** What I type as the name of a field: lower case, digits and `_`, a letter first, 40 at most. */
export const typedName = (typed: string): string =>
  typed
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, "_")
    .replace(/^[^a-z]+/, "")
    .slice(0, 40)

/** Why `name` cannot name a field among `others`; `null` when it can. */
export const nameProblem = (
  name: string,
  others: ReadonlyArray<string>,
  form: FormOf | "outputs",
): "empty" | "taken" | "reserved" | null => {
  if (name === "") return "empty"
  if (name.startsWith("daive_")) return "reserved"
  if (form !== null && form !== "outputs" && ANSWERED.includes(name)) return "reserved"
  return others.includes(name) ? "taken" : null
}

/** A name free among `taken`, made from `base`: `input`, `input_2`… */
export const freeName = (taken: ReadonlyArray<string>, base: string): string => {
  let name = base
  for (let count = 2; taken.includes(name); count += 1) name = `${base}_${count}`
  return name
}

// ——— Types ———

/** The types a field is given here; another one (a record, a target) is written in the JSON. */
export const FIELD_TYPES = [
  "string",
  "text",
  "markdown",
  "number",
  "boolean",
  "choice",
  "list",
  "date",
  "url",
  "branch",
  "path",
] as const
export type FieldTypeKey = (typeof FIELD_TYPES)[number]

/** The type as its choice says it; `null` for one only the JSON writes. */
export const typeKeyOf = (type: FieldType): FieldTypeKey | null => {
  if (typeof type === "string") {
    return (FIELD_TYPES as ReadonlyArray<string>).includes(type) ? (type as FieldTypeKey) : null
  }
  if ("choice" in type) return "choice"
  return isListType(type) && type.list === "string" ? "list" : null
}

/**
 * `spec` made of `type`: its default stays when it is a value of that type, the labels of its
 * choices when it still has them.
 */
export const withType = (spec: InputSpec, type: FieldType): InputSpec => {
  const { default: value, choiceLabels, multiline, ...rest } = spec
  const choices = typeof type === "object" && "choice" in type ? type.choice : []
  const labels = Object.entries(choiceLabels ?? {}).filter(([choice]) => choices.includes(choice))
  return {
    ...rest,
    type,
    ...(value === undefined || value === null || checkValue(type, value) !== null
      ? {}
      : { default: value }),
    ...(multiline === undefined || !isTextType(type) ? {} : { multiline }),
    ...(labels.length === 0 ? {} : { choiceLabels: Object.fromEntries(labels) }),
  }
}

/** `spec` made of the type chosen; a choice begins with two values, to write over. */
export const withTypeKey = (
  spec: InputSpec,
  key: FieldTypeKey,
  first: ReadonlyArray<string>,
): InputSpec =>
  withType(spec, key === "choice" ? { choice: first } : key === "list" ? { list: "string" } : key)

/** `spec` with `value` when nothing else gives one; `undefined`: none. */
export const withDefault = (spec: InputSpec, value: Value | undefined): InputSpec => {
  const { default: _default, ...rest } = spec
  return value === undefined ? rest : { ...rest, default: value }
}

/** `spec` that must hold a value, or may be left empty. */
export const withRequired = (spec: InputSpec, required: boolean): InputSpec => {
  const { required: _required, ...rest } = spec
  return required ? rest : { ...rest, required: false }
}

// ——— The fields of a form ———

/** One more field at the end, called `base` or a name free beside the others. */
export const addField = (
  document: WorkflowDocument,
  form: FormOf,
  base: string,
): WorkflowDocument => {
  const fields = fieldsOf(document, form)
  const name = freeName(
    fields.map((one) => one.name),
    base,
  )
  return withFields(document, form, [...fields, { name, type: "string", label: literal(name) }])
}

/** The field at `index` made `spec`; its name is `renameField`'s to change. */
export const setField = (
  document: WorkflowDocument,
  form: FormOf,
  index: number,
  spec: InputSpec,
): WorkflowDocument =>
  withFields(
    document,
    form,
    fieldsOf(document, form).map((one, at) => (at === index ? { ...spec, name: one.name } : one)),
  )

/** What an isolated copy takes from the inputs, `from` now called `to`. */
const placementRenamed = (
  placement: NonNullable<WorkflowDocument["placement"]>,
  from: string,
  to: string,
): NonNullable<WorkflowDocument["placement"]> => {
  if (placement._tag !== "Isolated") return placement
  const { _tag, ...inputs } = placement
  return {
    _tag,
    ...Object.fromEntries(
      Object.entries(inputs).map(([part, name]) => [
        part,
        // `branch: "target"` is the target's own, not an input's.
        name === from && !(part === "branch" && name === "target") ? to : name,
      ]),
    ),
  }
}

/**
 * The field at `index` called `to`, and whatever reads it reading `to`: references, conditions,
 * and for an input what fills it from the target. A label never changed follows the name.
 * Unchanged when `to` cannot name it.
 */
export const renameField = (
  document: WorkflowDocument,
  form: FormOf,
  index: number,
  to: string,
): WorkflowDocument => {
  const fields = fieldsOf(document, form)
  const field = fields[index]
  if (field === undefined || field.name === to) return document
  const others = fields.filter((_, at) => at !== index).map((one) => one.name)
  if (nameProblem(to, others, form) !== null) return document
  const from = field.name
  const named = withFields(
    document,
    form,
    fields.map((one, at) =>
      at === index
        ? {
            ...one,
            name: to,
            ...(isLiteral(one.label) && one.label.literal === from ? { label: literal(to) } : {}),
          }
        : one,
    ),
  )
  const read = renameReads(named, fieldRef(form, from), fieldRef(form, to))
  if (form !== null) return read
  return {
    ...read,
    ...(read.bindings === undefined
      ? {}
      : { bindings: bindingsWithInputRenamed(read.bindings, from, to) }),
    ...(read.placement === undefined
      ? {}
      : { placement: placementRenamed(read.placement, from, to) }),
  }
}

/**
 * Without the field at `index`, nor what filled it from the target. What reads it still does: it
 * is a problem to fix, on its card.
 */
export const removeField = (
  document: WorkflowDocument,
  form: FormOf,
  index: number,
): WorkflowDocument => {
  const fields = fieldsOf(document, form)
  const field = fields[index]
  if (field === undefined) return document
  const without = withFields(
    document,
    form,
    fields.filter((_, at) => at !== index),
  )
  return form !== null || without.bindings === undefined
    ? without
    : { ...without, bindings: bindingsWithoutInput(without.bindings, field.name) }
}

/** What reads the field `name` of `form`. */
export const fieldReaders = (document: WorkflowDocument, form: FormOf, name: string): Readers =>
  readersOf(document, fieldRef(form, name))

// ——— The answers of a question ———

type Ask = Extract<Step, { readonly kind: "ask" }>

const choicesOf = (document: WorkflowDocument, step: string): NonNullable<Ask["choices"]> => {
  const found = allSteps(document.steps).find((one) => one.step.id === step)?.step
  return found?.kind === "ask" ? (found.choices ?? []) : []
}

/** What reads the answer `answer` of the question `step`: conditions on it. */
export const answerReaders = (document: WorkflowDocument, step: string, answer: string): Readers =>
  answerReadersOf(document, step, answer)

/** The answer at `index` of the question `step` called `label`, the conditions on it following. */
export const labelAnswer = (
  document: WorkflowDocument,
  step: string,
  index: number,
  label: string,
): WorkflowDocument => {
  const before = choicesOf(document, step)
  const after = labelChoice(before, index, label)
  const [from, to] = [before[index]?.name, after[index]?.name]
  if (from === undefined || to === undefined) return document
  const named = updateStep(document, step, (one) =>
    one.kind === "ask" ? { ...one, choices: after } : one,
  )
  return from === to ? named : renameAnswer(named, step, from, to)
}

// ——— The outputs of the workflow ———

export type Output = readonly [name: string, given: string]

export const outputsOf = (document: WorkflowDocument): ReadonlyArray<Output> =>
  Object.entries(document.outputs ?? {})

const withOutputs = (
  document: WorkflowDocument,
  outputs: ReadonlyArray<Output>,
): WorkflowDocument => {
  const { outputs: _outputs, ...rest } = document
  return outputs.length === 0 ? rest : { ...rest, outputs: Object.fromEntries(outputs) }
}

/** One more output at the end, which reads nothing yet. */
export const addOutput = (document: WorkflowDocument, base: string): WorkflowDocument => {
  const outputs = outputsOf(document)
  const name = freeName(
    outputs.map(([one]) => one),
    base,
  )
  return withOutputs(document, [...outputs, [name, ""]])
}

/** The output at `index` made `output`; unchanged when another one has its name. */
export const setOutput = (
  document: WorkflowDocument,
  index: number,
  output: Output,
): WorkflowDocument => {
  const outputs = outputsOf(document)
  const others = outputs.filter((_, at) => at !== index).map(([one]) => one)
  if (nameProblem(output[0], others, "outputs") !== null) return document
  return withOutputs(
    document,
    outputs.map((one, at) => (at === index ? output : one)),
  )
}

export const removeOutput = (document: WorkflowDocument, index: number): WorkflowDocument =>
  withOutputs(
    document,
    outputsOf(document).filter((_, at) => at !== index),
  )
