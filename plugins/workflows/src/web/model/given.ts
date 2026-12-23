import {
  type CatalogSnapshot,
  effectiveBindings,
  type FieldType,
  launchableIn,
  parseSubjectKey,
  roleOf,
} from "@daive/sdk/contracts"
import type { Step, WorkflowDocument } from "../../shared/document.ts"
import { type Known, knownRef, loneRef, targetKindOf } from "../../shared/refs.ts"

/** What a step gets without my saying: the target it works on, and what is read from it. Pure. */

const kindOf = (type: FieldType | undefined): string | null =>
  typeof type === "object" && "target" in type ? type.target : null

export interface TargetGiven {
  /** The kind of target the action or function works on, for its picker; `null` when it takes none. */
  readonly kind: string | null
  /** The inputs the target fills: they need nothing of mine. */
  readonly filled: ReadonlySet<string>
}

const NOTHING: TargetGiven = { kind: null, filled: new Set() }

/** The target of `step`: the one it names, else the workflow's, when what it calls takes it. */
export const targetGivenOf = (
  document: WorkflowDocument,
  step: Step,
  known: ReadonlyArray<Known>,
  catalog: CatalogSnapshot,
): TargetGiven => {
  if (step.kind === "function") {
    const fn = catalog.functions.find((one) => one.id === step.function)
    return fn === undefined || fn.targetless === true ? NOTHING : { ...NOTHING, kind: fn.kind }
  }
  // One that goes on in a session keeps what the step that opened it was given.
  if (step.kind !== "action" || step.session !== undefined) return NOTHING
  const subject = parseSubjectKey(step.action)
  const action = subject === null ? null : launchableIn(catalog, subject)
  if (action === null) return NOTHING
  const bindings = effectiveBindings(action.bindings)
  const named = step.target === undefined ? null : loneRef(step.target)
  const kind =
    step.target === undefined
      ? targetKindOf(document)
      : named === null
        ? null
        : kindOf(knownRef(known, named)?.type)
  const binding =
    kind === null ? undefined : bindings.find((one) => one.kind === kind || one.kind === "*")
  return {
    kind: binding?.kind ?? bindings[0]?.kind ?? null,
    filled:
      binding === undefined
        ? new Set()
        : new Set([...Object.keys(binding.inputs ?? {}), roleOf(binding)]),
  }
}
