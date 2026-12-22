import {
  bindingsFollowing,
  type InputSpec,
  nameChanges,
  pathChanges,
  placementFollowing,
} from "@daive/sdk/contracts"
import { freeName, nameProblem } from "@daive/sdk/web"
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
 * Both are `InputSpec`s, edited by the shared `SpecsEditor`; each edit is a pure function from a
 * document to the next, and a name that changes takes with it whatever reads it. The outputs of the
 * workflow are here too: a name, and what it reads.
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

/** The names a field of `form` cannot take: a question gives them already. */
export const reservedIn = (form: FormOf): ReadonlyArray<string> => (form === null ? [] : ANSWERED)

/**
 * The fields of `form` become `fields`, in one edit. Whatever reads one renamed, or a field in it,
 * reads its new name: references, conditions, and for an input what fills it from the target or is
 * named after it. What reads one that is gone still does: it is a problem to fix, on its card.
 */
export const setFields = (
  document: WorkflowDocument,
  form: FormOf,
  fields: ReadonlyArray<InputSpec>,
): WorkflowDocument => {
  const before = fieldsOf(document, form)
  const next = pathChanges(before, fields).reduce(
    (now, { from, to }) => renameReads(now, fieldRef(form, from), fieldRef(form, to)),
    withFields(document, form, fields),
  )
  if (form !== null) return next
  const changes = nameChanges(before, fields)
  return {
    ...next,
    ...(next.bindings === undefined ? {} : { bindings: bindingsFollowing(next.bindings, changes) }),
    ...(next.placement === undefined
      ? {}
      : { placement: placementFollowing(next.placement, changes) }),
  }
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
  if (nameProblem(output[0], others) !== null) return document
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
