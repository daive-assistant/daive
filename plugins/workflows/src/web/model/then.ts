import { type OutputSpec, type Run, subjectKey, type Value } from "@daive/sdk/contracts"
import { allSteps, type Step, type WorkflowDocument } from "../../shared/document.ts"
import { refText } from "../../shared/refs.ts"
import type { Trace } from "../../shared/rpcs.ts"
import { freshId, insertAfter, newStep } from "./edit.ts"
import type { Gave } from "./fit.ts"

/** The kinds of step `Then` offers under « Or ». */
export type ThenKind = "ask" | "if" | "each" | "repeat" | "wait"

/**
 * What I chose in `Then`: an action, its inputs filled by the run's outputs (input → output), or a
 * kind of step; `For each` names the list it goes over.
 */
export type ThenChoice =
  | {
      readonly _tag: "Action"
      readonly action: string
      readonly name: string
      readonly inputs: Readonly<Record<string, string>>
    }
  | { readonly _tag: "Kind"; readonly kind: ThenKind; readonly each?: string | undefined }

/**
 * The run `Then` follows, as the bench holds it: `run` itself is the workflow's run (`whole`), or
 * a run of the action `action`, adopted by a step or done by one of the workflow's steps.
 */
export interface ThenSource {
  readonly run: string
  readonly action: string
  readonly whole: boolean
}

/** What a run gave: each declared output that holds a value, in their order. Pure. */
export const gaveOf = (
  outputs: Readonly<Record<string, Value>>,
  specs: ReadonlyArray<OutputSpec>,
): ReadonlyArray<Gave> =>
  specs.flatMap((spec) => {
    const value = outputs[spec.name]
    if (value === undefined || value === null) return []
    return [
      { name: spec.name, type: spec.type, count: Array.isArray(value) ? value.length : undefined },
    ]
  })

/** The source of `Then` on `run`, its workflow's run `parent` when it is a step of one. */
export const sourceOf = (run: Run, parent: Run | null): { readonly open: string } & ThenSource =>
  parent === null
    ? {
        open: run.id,
        run: run.id,
        action: subjectKey(run.subject),
        whole: run.subject.kind === "workflow",
      }
    : { open: parent.id, run: run.id, action: subjectKey(run.subject), whole: false }

/**
 * The reference to the output `output` of the run `source` in the bench's `document`: the step
 * that adopted it, the workflow's own output for a workflow's run, else the last step that runs
 * its action. `null` when nothing in the document gives it.
 */
export const givenOf = (
  document: WorkflowDocument,
  trace: Trace,
  source: ThenSource,
  output: string,
): string | null => {
  const adopted = Object.entries(trace.adopt).find(([, run]) => run === source.run)?.[0]
  if (adopted !== undefined) return refText(`${adopted}.${output}`)
  if (source.whole) return document.outputs?.[output] ?? null
  const step = allSteps(document.steps)
    .map(({ step: one }) => one)
    .filter((one) => one.kind === "action" && one.action === source.action)
    .at(-1)
  return step === undefined ? null : refText(`${step.id}.${output}`)
}

/**
 * `document` with what I chose in `Then` added at its end: an action, its inputs given the run's
 * outputs; or a step of a kind (`For each` over the run's list). Pure.
 */
export const withThen = (
  document: WorkflowDocument,
  trace: Trace,
  source: ThenSource,
  choice: ThenChoice,
): WorkflowDocument => {
  const last = document.steps.at(-1)?.id ?? null
  const ref = (output: string) => givenOf(document, trace, source, output)
  let step: Step
  if (choice._tag === "Action") {
    const inputs: Record<string, string> = {}
    for (const [input, output] of Object.entries(choice.inputs)) {
      const given = ref(output)
      if (given !== null) inputs[input] = given
    }
    step = {
      id: freshId(document, choice.name),
      kind: "action",
      action: choice.action,
      ...(Object.keys(inputs).length === 0 ? {} : { inputs }),
    }
  } else {
    const made = newStep(document, choice.kind)
    const of = choice.each === undefined ? null : ref(choice.each)
    step = made.kind === "each" && of !== null ? { ...made, of } : made
  }
  return insertAfter(document, last, step)
}
