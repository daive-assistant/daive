import {
  type CatalogSnapshot,
  fingerprint,
  launchableIn,
  parseSubjectKey,
  type RunStepHead,
  type Value,
} from "@daive/sdk/contracts"
import { eventOf, isBlock, type Step, type WorkflowDocument } from "./document.ts"
import type { Fate } from "./rpcs.ts"

/**
 * What is kept from one try to the next, the same calculation for the engine and for the bench.
 *
 * A step's print (`RunStepHead.print`) is three fingerprints joined by dots: its shape (the step as
 * written, its label aside), what it calls (the action's `digest`, sub-workflows included, or the
 * function's spec) and the values it was given (its inputs resolved, its target). The engine keeps
 * a step whose whole print is the same; the bench, which has no values before a try, reads the
 * first two parts only.
 */

/** The print of a step that calls nothing (a question, a wait, a block). */
const NOTHING = ""

/** What a step calls: the action's digest, the function's spec, the event's fields; `""` for the others. */
export const calledOf = (step: Step, catalog: CatalogSnapshot): string => {
  if (step.kind === "action") {
    const subject = parseSubjectKey(step.action)
    return (subject === null ? null : launchableIn(catalog, subject))?.digest ?? NOTHING
  }
  if (step.kind === "function") {
    const fn = catalog.functions.find((one) => one.id === step.function)
    if (fn === undefined) return NOTHING
    const spec = {
      id: fn.id,
      kind: fn.kind,
      targetless: fn.targetless ?? false,
      inputs: fn.inputs,
      outputs: fn.outputs,
      effect: fn.effect,
      trust: fn.trust,
    }
    return fingerprint(JSON.parse(JSON.stringify(spec)) as Value)
  }
  if (step.kind === "event") {
    const event = eventOf(catalog, step.event)
    return event === null ? NOTHING : fingerprint(JSON.parse(JSON.stringify(event.data)) as Value)
  }
  return NOTHING
}

/** The step as written, its label aside: what changes what it does. */
export const shapeOf = (step: Step): string => {
  const { label: _label, ...rest } = step
  return fingerprint(JSON.parse(JSON.stringify(rest)) as Value)
}

/** The print of `step` given `values` (its resolved inputs and target). */
export const printOf = (step: Step, catalog: CatalogSnapshot, values: Value): string =>
  [shapeOf(step), fingerprint(calledOf(step, catalog)), fingerprint(values)].join(".")

/** The parts of a print; a print of another form has none. */
const partsOf = (print: string) => {
  const [shape, called, values] = print.split(".")
  return values === undefined ? null : { shape, called, values }
}

/**
 * Whether a step's result can serve again: every leaf's. An action's run is read again for its
 * outputs; a read, a question, a wait and a write give back the values the run that did them wrote
 * (`RunScope.steps.valuesOf`), and a kept write is never sent twice (`already sent, kept`). A block
 * is kept when its whole content is.
 */
export const keepable = (step: Step): boolean => !isBlock(step)

const KEPT: Fate = { fate: "kept", why: "same" }
const runs = (why: Fate["why"]): Fate => ({ fate: "runs", why })

export interface FatesInput {
  readonly document: WorkflowDocument
  readonly catalog: CatalogSnapshot
  /** The heads of the last try, by key (`RunScope.steps.of`, `WatchRunSteps`). */
  readonly heads: ReadonlyMap<string, RunStepHead>
  /** Step key -> a finished run that stands for it (`Reuse.adopt`). */
  readonly adopt?: Readonly<Record<string, string>>
}

/**
 * What the next try does with each step, by its id, and why: the engine's keeping, on what the
 * bench knows before a try. In a sequence, every step before the first that runs is kept, and
 * every step after it runs (`after`), even with no thread between them: a common folder is a link
 * too. Each branch of a `parallel` keeps on its own; a block is kept when its whole content is.
 * A step inside an `each` is told by its first item, inside a `repeat` by its last turn. The values
 * a step will be given are not known yet: a step whose inputs or target change is told `kept`
 * here, and runs.
 */
export const fatesOf = (input: FatesInput): Readonly<Record<string, Fate>> => {
  const { catalog, heads } = input
  const adopt = input.adopt ?? {}
  const fates: Record<string, Fate> = {}

  const ownFate = (step: Step, key: string): Fate => {
    if (step.kind === "action" && adopt[key] !== undefined) return KEPT
    const head = heads.get(key)
    if (head === undefined) return runs("never")
    if (head.state === "failed" || head.state === "stopped") return runs("failed")
    if (head.state !== "done") return runs("never")
    if (!keepable(step)) return runs("never")
    const parts = partsOf(head.print)
    if (parts === null || parts.shape !== shapeOf(step)) return runs("changed")
    if (parts.called !== fingerprint(calledOf(step, catalog))) return runs("actionChanged")
    return KEPT
  }

  /** Records `fate` for `step`, the first told of it winning. */
  const tell = (step: Step, fate: Fate, record: boolean) => {
    if (record && fates[step.id] === undefined) fates[step.id] = fate
  }

  /** Whether `prefix[n].` has a head: the turn or the item `n` was tried. */
  const tried = (prefix: string) => [...heads.keys()].some((key) => key.startsWith(prefix))

  /** Walks `steps` with `keeping`; what it is after them, and the first reason one runs. */
  const walk = (
    steps: ReadonlyArray<Step>,
    prefix: string,
    keeping: boolean,
    record: boolean,
  ): { keeping: boolean; why: Fate["why"] | null } => {
    let why: Fate["why"] | null = null
    for (const step of steps) {
      const out = one(step, prefix, keeping, record)
      if (out.fate === "runs" && why === null) why = out.why
      keeping = keeping && out.fate === "kept"
    }
    return { keeping, why }
  }

  const one = (step: Step, prefix: string, keeping: boolean, record: boolean): Fate => {
    const key = prefix + step.id
    let inner: { keeping: boolean; why: Fate["why"] | null }
    switch (step.kind) {
      case "action":
      case "function":
      case "code":
      case "event":
      case "ask":
      case "wait": {
        const own = ownFate(step, key)
        const fate = own.fate === "kept" && !keeping ? runs("after") : own
        tell(step, fate, record)
        return fate
      }
      case "if": {
        const took = heads.get(key)?.took ?? null
        inner = { keeping: false, why: "never" }
        for (const [index, branch] of step.cases.entries()) {
          const out = walk(branch.steps, prefix, keeping, record)
          if (took === String(index)) inner = out
        }
        const otherwise = walk(step.otherwise ?? [], prefix, keeping, record)
        if (took === "otherwise") inner = otherwise
        break
      }
      case "parallel": {
        const outs = step.branches.map((branch) => walk(branch.steps, prefix, keeping, record))
        inner = {
          keeping: outs.every((out) => out.keeping),
          why: outs.find((out) => out.why !== null)?.why ?? null,
        }
        break
      }
      case "each": {
        inner = walk(step.steps, `${key}[0].`, keeping, record)
        for (let index = 1; tried(`${key}[${index}].`); index++) {
          const out = walk(step.steps, `${key}[${index}].`, keeping, false)
          inner = { keeping: inner.keeping && out.keeping, why: inner.why ?? out.why }
        }
        break
      }
      case "repeat": {
        let last = 1
        while (last < step.upTo && tried(`${key}[${last + 1}].`)) last += 1
        let turnKeeping = keeping
        inner = { keeping, why: null }
        for (let n = 1; n <= last; n++) {
          const out = walk(step.steps, `${key}[${n}].`, turnKeeping, record && n === last)
          turnKeeping = out.keeping
          inner = { keeping: out.keeping, why: inner.why ?? out.why }
        }
        break
      }
    }
    const head = heads.get(key)
    const kept = keeping && inner.keeping && head?.state === "done"
    const fate = kept ? KEPT : runs(keeping ? (inner.why ?? "never") : "after")
    tell(step, fate, record)
    return fate
  }

  walk(input.document.steps, "", true, true)
  return fates
}
