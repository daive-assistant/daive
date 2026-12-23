import {
  type CatalogSnapshot,
  eventInputSpecs,
  type InputSpec,
  launchableIn,
  parseSubjectKey,
  type Value,
} from "@daive/sdk/contracts"
import { allSteps, eventOf, type Step, type WorkflowDocument } from "./document.ts"
import { refsIn, refText } from "./refs.ts"

/** The inputs a step of `kind` takes, as the catalog declares them; `null` for another step. */
export const inputSpecsOf = (
  step: Step,
  catalog: CatalogSnapshot,
): ReadonlyArray<InputSpec> | null => {
  if (step.kind === "action") {
    const subject = parseSubjectKey(step.action)
    return (subject === null ? null : launchableIn(catalog, subject))?.inputs ?? null
  }
  if (step.kind === "function") {
    return catalog.functions.find((one) => one.id === step.function)?.inputs ?? null
  }
  if (step.kind === "event") {
    const event = eventOf(catalog, step.event)
    return event === null ? null : eventInputSpecs(event)
  }
  return null
}

/** An input of a step the keep dialog may ask each time: its value now, and whether I typed it. */
export interface Askable {
  readonly step: string
  readonly stepLabel: string
  readonly input: InputSpec
  /** The value the step is given now: mine, else the input's default; `null` without either. */
  readonly value: Value
  /** I typed it (a value written in the step, not a reference): asked each time by default. */
  readonly typed: boolean
}

/**
 * The inputs of the steps that the keep dialog offers to ask each time: every input of an action
 * a function or an event that holds no reference (what flows from a step stays a thread), the ones I typed
 * first. A step of the workflow given a reference to an input of the workflow is asked already.
 * Pure.
 */
export const askablesOf = (
  document: WorkflowDocument,
  catalog: CatalogSnapshot,
): ReadonlyArray<Askable> => {
  const found: Array<Askable> = []
  for (const { step } of allSteps(document.steps)) {
    if (step.kind !== "action" && step.kind !== "function" && step.kind !== "event") continue
    // It has the inputs of the step whose session it takes up.
    if (step.kind === "action" && step.session !== undefined) continue
    const specs = inputSpecsOf(step, catalog) ?? []
    for (const input of specs) {
      const given = step.inputs?.[input.name]
      if (given !== undefined && refsIn(given).length > 0) continue
      found.push({
        step: step.id,
        stepLabel: step.label ?? step.id,
        input,
        value: given ?? input.default ?? null,
        typed: given !== undefined,
      })
    }
  }
  return found.toSorted((a, b) => Number(b.typed) - Number(a.typed))
}

/** The name of an input of the workflow: `name`, or one free beside the others. */
const freeName = (taken: ReadonlySet<string>, wanted: string, step: string): string => {
  if (!taken.has(wanted)) return wanted
  const base = `${step.replace(/-/g, "_")}_${wanted}`.slice(0, 37)
  if (!taken.has(base)) return base
  for (let n = 2; ; n++) {
    const one = `${base}_${n}`
    if (!taken.has(one)) return one
  }
}

/** Gives `step` (anywhere in `steps`) to `change`. */
const changeStep = (
  steps: ReadonlyArray<Step>,
  id: string,
  change: (step: Step) => Step,
): ReadonlyArray<Step> =>
  steps.map((step): Step => {
    if (step.id === id) return change(step)
    switch (step.kind) {
      case "if":
        return {
          ...step,
          cases: step.cases.map((one) => ({ ...one, steps: changeStep(one.steps, id, change) })),
          ...(step.otherwise === undefined
            ? {}
            : { otherwise: changeStep(step.otherwise, id, change) }),
        }
      case "parallel":
        return {
          ...step,
          branches: step.branches.map((one) => ({
            ...one,
            steps: changeStep(one.steps, id, change),
          })),
        }
      case "each":
      case "repeat":
        return { ...step, steps: changeStep(step.steps, id, change) }
      default:
        return step
    }
  })

/**
 * The document kept with each `ask`ed input of a step made an input of the workflow: typed as the
 * step's input, its value now as its default, the step given `{{ input.<name> }}`. An input that
 * is not one of an action's or a function's is left out (`unknown` gives them). Pure.
 */
export const askEachTime = (
  document: WorkflowDocument,
  ask: ReadonlyArray<{ readonly step: string; readonly input: string }>,
  catalog: CatalogSnapshot,
): { readonly document: WorkflowDocument; readonly unknown: ReadonlyArray<string> } => {
  const askables = askablesOf(document, catalog)
  const taken = new Set((document.inputs ?? []).map((one) => one.name))
  const inputs: Array<InputSpec> = [...(document.inputs ?? [])]
  const unknown: Array<string> = []
  let steps = document.steps
  for (const one of ask) {
    const found = askables.find((it) => it.step === one.step && it.input.name === one.input)
    if (found === undefined) {
      unknown.push(`${one.step}.${one.input}`)
      continue
    }
    const name = freeName(taken, one.input, one.step)
    taken.add(name)
    const { default: _default, ...spec } = found.input
    inputs.push({ ...spec, name, ...(found.value === null ? {} : { default: found.value }) })
    steps = changeStep(steps, one.step, (step) =>
      step.kind === "action" || step.kind === "function" || step.kind === "event"
        ? { ...step, inputs: { ...step.inputs, [one.input]: refText(`input.${name}`) } }
        : step,
    )
  }
  return {
    document: {
      ...document,
      ...(inputs.length === 0 ? {} : { inputs }),
      steps,
    },
    unknown,
  }
}
