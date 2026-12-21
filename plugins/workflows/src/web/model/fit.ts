import {
  ANY_KIND,
  assignable,
  type FieldType,
  isRequired,
  type Launchable,
  type RunSummary,
  subjectKey,
} from "@daive/sdk/contracts"
import { isLiteral } from "@daive/sdk/i18n"

/** What a finished run gave: one of its outputs that holds a value. */
export interface Gave {
  readonly name: string
  readonly type: FieldType
  /** How many items, when it is a list. */
  readonly count?: number | undefined
}

/**
 * How an input of a next action is filled: by an output of the run (`taken`), or left empty with
 * the outputs that could fill it first (`candidates`, a tie: several of the right type, none of
 * its name), or with none at all.
 */
export interface Filled {
  readonly input: string
  /** The output that fills it; `null` when it stays empty. */
  readonly taken: string | null
  /** A tie: every output of its type, in the run's order. Empty when `taken` is set. */
  readonly candidates: ReadonlyArray<string>
  /** It must hold a value for the action to start (required, with no default). */
  readonly needed: boolean
}

/** A next action, as `Then` offers it. */
export interface Fit {
  readonly launchable: Launchable
  /** Its subject key: `agent:fix-findings`. */
  readonly action: string
  /** Its required inputs, as they are filled. */
  readonly inputs: ReadonlyArray<Filled>
  /** How many of its inputs an output of the run fills. */
  readonly taken: number
  /** The inputs it still needs from me (`you give branch`). */
  readonly missing: ReadonlyArray<string>
  /** Nothing missing: « Ready with what it gave ». */
  readonly ready: boolean
  /** Whether it takes the run's target. */
  readonly onTarget: boolean
  /** How many times it was launched right after the finished run's action. */
  readonly after: number
}

const nameOf = (launchable: Launchable): string =>
  isLiteral(launchable.label) ? launchable.label.literal : launchable.subject.name

/** Whether `launchable` takes a target of `kind`. */
const takesKind = (launchable: Launchable, kind: string): boolean =>
  launchable.bindings.some((binding) => binding.kind === kind || binding.kind === ANY_KIND)

/** Whether `a` and `b` are the very same type. */
const sameType = (a: FieldType, b: FieldType): boolean => JSON.stringify(a) === JSON.stringify(b)

/** The inputs the binding of `launchable` on a target of `kind` fills from that target. */
const boundBy = (launchable: Launchable, kind: string | null): ReadonlySet<string> => {
  if (kind === null) return new Set()
  const binding =
    launchable.bindings.find((one) => one.kind === kind) ??
    launchable.bindings.find((one) => one.kind === ANY_KIND)
  return new Set(Object.keys(binding?.inputs ?? {}))
}

/**
 * How each required input of `launchable` is filled by `outputs`; those its binding fills from the
 * run's target of kind `target` are the target's, never asked.
 */
const fillsOf = (
  launchable: Launchable,
  outputs: ReadonlyArray<Gave>,
  target: string | null,
): ReadonlyArray<Filled> => {
  const bound = boundBy(launchable, target)
  return launchable.inputs
    .filter((input) => isRequired(input) && !bound.has(input.name))
    .map((input) => {
      const needed = input.default === undefined
      const named = outputs.find(
        (output) => output.name === input.name && assignable(output.type, input.type),
      )
      if (named !== undefined)
        return { input: input.name, taken: named.name, candidates: [], needed }
      // By its type alone, only the very type: any text fills a text input, which would offer too much.
      const typed = outputs.filter((output) => sameType(output.type, input.type))
      const [one] = typed
      if (typed.length === 1 && one !== undefined) {
        return { input: input.name, taken: one.name, candidates: [], needed }
      }
      return {
        input: input.name,
        taken: null,
        candidates: typed.map((output) => output.name),
        needed,
      }
    })
}

/**
 * The actions that may come after a run that gave `outputs` on a target of kind `target` (`null`:
 * none), ranked as `Then` shows them. Each required input is filled by the output of its name
 * that fits its type, else by the output of its very type when it is the only one; a tie leaves
 * it empty, its candidates first. The target passes when the action takes its kind, and fills the
 * inputs its binding takes from it. An action comes when it
 * takes the target or one output at least; one with an issue never comes.
 *
 * Rank: all filled first, then the number of inputs taken, then how often it was launched after
 * this one (`after`, by subject key), then the name. Pure.
 */
export const fitsAfter = (
  outputs: ReadonlyArray<Gave>,
  target: string | null,
  launchables: ReadonlyArray<Launchable>,
  after: ReadonlyMap<string, number> = new Map(),
): ReadonlyArray<Fit> => {
  const fits: Array<Fit & { readonly name: string }> = []
  for (const launchable of launchables) {
    if (launchable.issues.length > 0) continue
    const onTarget = target !== null && takesKind(launchable, target)
    // An action that needs a target the run had none of, or another kind of, cannot follow it.
    if (launchable.bindings.length > 0 && !onTarget) continue
    const inputs = fillsOf(launchable, outputs, onTarget ? target : null)
    const taken = inputs.filter((one) => one.taken !== null).length
    if (!onTarget && taken === 0) continue
    const missing = inputs.filter((one) => one.taken === null && one.needed).map((one) => one.input)
    const action = subjectKey(launchable.subject)
    fits.push({
      launchable,
      action,
      inputs,
      taken,
      missing,
      ready: missing.length === 0,
      onTarget,
      after: after.get(action) ?? 0,
      name: nameOf(launchable),
    })
  }
  return fits
    .toSorted(
      (a, b) =>
        Number(b.ready) - Number(a.ready) ||
        b.taken - a.taken ||
        b.after - a.after ||
        a.name.localeCompare(b.name) ||
        a.action.localeCompare(b.action),
    )
    .map(({ name: _, ...fit }) => fit)
}

/** The target a run is grouped by: its first one, or none. */
const lineOf = (run: RunSummary): string => {
  const [first] = Object.values(run.targets).flat()
  return first === undefined ? "" : `${first.kind}:${first.id}`
}

/**
 * How many times each action was launched right after a run of `action` on the same target (or on
 * none): the next run I launched there, steps of other runs left out. Pure.
 */
export const followersOf = (
  runs: ReadonlyArray<RunSummary>,
  action: string,
): ReadonlyMap<string, number> => {
  const lines = new Map<string, Array<RunSummary>>()
  for (const run of runs) {
    if (run.parent !== null) continue
    const line = lineOf(run)
    lines.set(line, [...(lines.get(line) ?? []), run])
  }
  const counts = new Map<string, number>()
  for (const line of lines.values()) {
    const sorted = line.toSorted((a, b) => a.createdAt - b.createdAt)
    sorted.forEach((run, index) => {
      const next = sorted[index + 1]
      if (next === undefined || subjectKey(run.subject) !== action) return
      const key = subjectKey(next.subject)
      counts.set(key, (counts.get(key) ?? 0) + 1)
    })
  }
  return counts
}
