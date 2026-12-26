import {
  Binding,
  customEventName,
  type EventKind,
  type FieldType,
  followSpecs,
  InputName,
  InputSpec,
  type NamedSchema,
  OutputSpec,
  PlacementRule,
  Value,
  WorkspaceHint,
} from "@daive/sdk/contracts"
import { Schema } from "effect"

/**
 * A workflow, as it is kept in the project, in git: `<project>/workflows/<name>.json`, under the
 * plugin's `authoredDirectory`. The name of the file is its key. A tree of steps, never a free
 * graph: what is drawn is what runs, and no position is stored (the canvas computes them).
 */

/** A step's id: unique in its workflow, the head of the references to what it gave. */
export const StepId = Schema.String.check(Schema.isPattern(/^[a-z][a-z0-9-]{0,39}$/))

/** The heads a reference reads besides the steps: no step takes one of them as its id. */
export const RESERVED_IDS = ["input", "target", "item", "turn"] as const

/** A span of time as I write it: `10 minutes`, `2 hours`, `1 day`. */
export const Span = Schema.String.check(Schema.isPattern(/^[1-9]\d{0,3} (minute|hour|day)s?$/))

/** How long a span lasts, in milliseconds; `null` when the text is not a span. */
export const spanMs = (span: string): number | null => {
  const match = /^([1-9]\d{0,3}) (minute|hour|day)s?$/.exec(span)
  if (match === null) return null
  const unit = match[2] === "minute" ? 60_000 : match[2] === "hour" ? 3_600_000 : 86_400_000
  return Number(match[1]) * unit
}

/** What a failed step does to what follows: `stop` (the default) or `continue`. */
export const IfFails = Schema.Literals(["stop", "continue"])
export type IfFails = typeof IfFails.Type

/**
 * A value a step is given: any JSON, where each string may hold references (`{{ review.findings }}`,
 * `refs.ts`). A string that is only one reference is the typed value; otherwise text.
 */
export const Given = Value
export type Given = Value

/** What every step has. */
interface Common {
  readonly id: string
  readonly label?: string
  readonly ifFails?: IfFails
}

/** Launches an action (an agent, a script, a workflow), in the workflow's own folder. */
export interface ActionStep extends Common {
  readonly kind: "action"
  /** A subject key: `agent:review`. */
  readonly action: string
  /** One reference to a target; without it, the workflow's target when the action takes its kind. */
  readonly target?: string
  readonly inputs?: { readonly [name: string]: Given }
  /**
   * Instead of launching, takes up the session an earlier step of the same action opened (its id):
   * Claude reads `message` with all it knows already, and gives the action's outputs again. It
   * keeps the target and the inputs of that step: `target` and `inputs` are an issue here.
   */
  readonly session?: string
  /** What it is told, with `session`: text, its references written in. */
  readonly message?: string
}

/** Calls a plugin's function: a read, or a write, which asks me unless the workflow allows it. */
export interface FunctionStep extends Common {
  readonly kind: "function"
  /** `<plugin>.<name>`: `gitlab.post_review`. */
  readonly function: string
  readonly target?: string
  readonly inputs?: { readonly [name: string]: Given }
  /** A read only: tried again after 10 s, 1 min, 5 min. On a write, an issue. */
  readonly retries?: 1 | 2 | 3
}

/**
 * Runs a small program written here, for this step alone: `script.ts` of a script, without being
 * one (`@daive/plugin-scripts`, `StepCode`). It reads what the steps before gave by its `inputs`
 * only: a reference in its code is text like any other. Each write it makes asks me.
 */
export interface CodeStep extends Common {
  readonly kind: "code"
  /** Its lines: a whole TypeScript module, whose default export takes `(input, daive)`. */
  readonly code: ReadonlyArray<string>
  readonly inputs?: { readonly [name: string]: Given }
  /** What it returns, by name. */
  readonly outputs?: ReadonlyArray<OutputSpec>
  /** In seconds; two minutes without it, an hour at most. */
  readonly timeout?: number
}

/**
 * Records an event of mine (Tooling › Events), once per run and per place of the step: my
 * automations may start on it. It gives nothing beside `ok` and `error`.
 */
export interface EventStep extends Common {
  readonly kind: "event"
  /** Its whole name: `custom.build_finished`. */
  readonly event: string
  /** Its fields, by name. */
  readonly inputs?: { readonly [name: string]: Given }
}

/** A choice of an `ask` step. */
export interface AskChoice {
  readonly name: string
  readonly label: string
}

/** Asks me, and waits days if it must. */
export interface AskStep extends Common {
  readonly kind: "ask"
  readonly question: string
  /** Markdown shown with the question; may hold references. */
  readonly show?: string
  readonly fields?: ReadonlyArray<InputSpec>
  readonly choices?: ReadonlyArray<AskChoice>
}

/** What a `wait` compares with what it was when another step began: an old pipeline is not new. */
export interface Fresh {
  readonly field: string
  readonly since: string
}

/** Waits a time (`for`), or until a condition on the target holds (`until`, up to `upTo`). */
export interface WaitStep extends Common {
  readonly kind: "wait"
  readonly for?: string
  /** A condition that reads only `target.*`. */
  readonly until?: string
  readonly fresh?: Fresh
  /** Required with `until`. */
  readonly upTo?: string
}

/** One case of an `if`. */
export interface IfCase {
  readonly when: string
  readonly label?: string
  readonly steps: ReadonlyArray<Step>
}

/** Runs the steps of the first case whose condition holds, else `otherwise`. */
export interface IfStep extends Common {
  readonly kind: "if"
  readonly cases: ReadonlyArray<IfCase>
  readonly otherwise?: ReadonlyArray<Step>
}

/** One branch of a `parallel`. */
export interface Branch {
  readonly label: string
  readonly steps: ReadonlyArray<Step>
}

/** Runs its branches at once; it fails once all have ended, when one failed. */
export interface ParallelStep extends Common {
  readonly kind: "parallel"
  readonly branches: ReadonlyArray<Branch>
}

/** Runs its steps for each item of a list (`of`, one reference), `atOnce` at a time (3). */
export interface EachStep extends Common {
  readonly kind: "each"
  readonly of: string
  readonly atOnce?: number
  readonly steps: ReadonlyArray<Step>
}

/** Runs its steps again until `until` holds, `upTo` turns at most. */
export interface RepeatStep extends Common {
  readonly kind: "repeat"
  readonly until: string
  readonly upTo: number
  readonly steps: ReadonlyArray<Step>
}

export type Step =
  | ActionStep
  | FunctionStep
  | CodeStep
  | EventStep
  | AskStep
  | WaitStep
  | IfStep
  | ParallelStep
  | EachStep
  | RepeatStep

export type StepKind = Step["kind"]

/** The ten kinds of step, in the order the editor offers them. */
export const STEP_KINDS: ReadonlyArray<StepKind> = [
  "action",
  "function",
  "code",
  "event",
  "ask",
  "if",
  "parallel",
  "each",
  "repeat",
  "wait",
]

/** The kinds of step that hold steps. */
export type BlockStep = IfStep | ParallelStep | EachStep | RepeatStep

export const isBlock = (step: Step): step is BlockStep =>
  step.kind === "if" || step.kind === "parallel" || step.kind === "each" || step.kind === "repeat"

const common = {
  id: StepId,
  label: Schema.optionalKey(Schema.String),
  ifFails: Schema.optionalKey(IfFails),
}

const Inputs = Schema.Record(Schema.String, Given)

/**
 * An object of `fields` that keeps the keys it does not know, after its own: read as they are,
 * written back, and told as problems (`unknownKeysOf`). Dropped in silence, a misspelled key would
 * change what a step does with nothing to say it.
 */
const open = <F extends Schema.Struct.Fields>(fields: F) =>
  Schema.StructWithRest(Schema.Struct(fields), [Schema.Record(Schema.String, Schema.Unknown)])

export const ActionStep: Schema.Codec<ActionStep> = open({
  ...common,
  kind: Schema.Literal("action"),
  action: Schema.String,
  session: Schema.optionalKey(StepId),
  message: Schema.optionalKey(Schema.String),
  target: Schema.optionalKey(Schema.String),
  inputs: Schema.optionalKey(Inputs),
})

export const FunctionStep: Schema.Codec<FunctionStep> = open({
  ...common,
  kind: Schema.Literal("function"),
  function: Schema.String,
  target: Schema.optionalKey(Schema.String),
  inputs: Schema.optionalKey(Inputs),
  retries: Schema.optionalKey(Schema.Literals([1, 2, 3])),
})

/** The longest a step's code may run, in seconds. */
export const CODE_SECONDS = 3_600

export const CodeStep: Schema.Codec<CodeStep, unknown> = open({
  ...common,
  kind: Schema.Literal("code"),
  code: Schema.Array(Schema.String),
  inputs: Schema.optionalKey(Schema.Record(InputName, Given)),
  outputs: Schema.optionalKey(Schema.Array(OutputSpec)),
  timeout: Schema.optionalKey(
    Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: CODE_SECONDS })),
  ),
})

export const EventStep: Schema.Codec<EventStep> = open({
  ...common,
  kind: Schema.Literal("event"),
  event: Schema.String,
  inputs: Schema.optionalKey(Inputs),
})

export const AskStep: Schema.Codec<AskStep, unknown> = open({
  ...common,
  kind: Schema.Literal("ask"),
  question: Schema.String,
  show: Schema.optionalKey(Schema.String),
  fields: Schema.optionalKey(Schema.Array(InputSpec)),
  choices: Schema.optionalKey(
    Schema.Array(Schema.Struct({ name: InputName, label: Schema.String })),
  ),
})

export const WaitStep: Schema.Codec<WaitStep> = open({
  ...common,
  kind: Schema.Literal("wait"),
  for: Schema.optionalKey(Span),
  until: Schema.optionalKey(Schema.String),
  fresh: Schema.optionalKey(Schema.Struct({ field: Schema.String, since: StepId })),
  upTo: Schema.optionalKey(Span),
})

// The file's side is any JSON here: the type of a field reads from more than one notation.
const Steps: Schema.Codec<ReadonlyArray<Step>, unknown> = Schema.Array(
  Schema.suspend((): Schema.Codec<Step, unknown> => Step),
)

export const IfStep: Schema.Codec<IfStep, unknown> = open({
  ...common,
  kind: Schema.Literal("if"),
  cases: Schema.Array(
    Schema.Struct({ when: Schema.String, label: Schema.optionalKey(Schema.String), steps: Steps }),
  ),
  otherwise: Schema.optionalKey(Steps),
})

export const ParallelStep: Schema.Codec<ParallelStep, unknown> = open({
  ...common,
  kind: Schema.Literal("parallel"),
  branches: Schema.Array(Schema.Struct({ label: Schema.String, steps: Steps })),
})

export const EachStep: Schema.Codec<EachStep, unknown> = open({
  ...common,
  kind: Schema.Literal("each"),
  of: Schema.String,
  atOnce: Schema.optionalKey(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 10 }))),
  steps: Steps,
})

export const RepeatStep: Schema.Codec<RepeatStep, unknown> = open({
  ...common,
  kind: Schema.Literal("repeat"),
  until: Schema.String,
  upTo: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 5 })),
  steps: Steps,
})

export const Step: Schema.Codec<Step, unknown> = Schema.Union([
  ActionStep,
  FunctionStep,
  CodeStep,
  EventStep,
  AskStep,
  WaitStep,
  IfStep,
  ParallelStep,
  EachStep,
  RepeatStep,
])

/** The keys each kind of step has, beside those every step has. */
const KEYS: Readonly<Record<StepKind, ReadonlyArray<string>>> = {
  action: ["action", "session", "message", "target", "inputs"],
  function: ["function", "target", "inputs", "retries"],
  code: ["code", "inputs", "outputs", "timeout"],
  event: ["event", "inputs"],
  ask: ["question", "show", "fields", "choices"],
  wait: ["for", "until", "fresh", "upTo"],
  if: ["cases", "otherwise"],
  parallel: ["branches"],
  each: ["of", "atOnce", "steps"],
  repeat: ["until", "upTo", "steps"],
}

/** The keys of `step` that no step of its kind has, in the order they are written. */
export const unknownKeysOf = (step: Step): ReadonlyArray<string> => {
  const known = new Set(["id", "kind", ...Object.keys(common), ...KEYS[step.kind]])
  return Object.keys(step).filter((key) => !known.has(key))
}

/** The version of the workflow files this plugin reads and writes. */
export const DOCUMENT_VERSION = 1

export const WorkflowDocument = Schema.Struct({
  version: Schema.Literal(DOCUMENT_VERSION),
  label: Schema.String,
  description: Schema.optionalKey(Schema.String),
  /** What I give at launch, as an agent's: `{{ input.<name> }}`. */
  inputs: Schema.optionalKey(Schema.Array(InputSpec)),
  /** The kinds of target it starts from, as an agent's. */
  bindings: Schema.optionalKey(Schema.Array(Binding)),
  /** The only workspaces it works in, as each machine finds them; every one without it. */
  workspaces: Schema.optionalKey(Schema.Array(WorkspaceHint)),
  /** `false`: its targets do not offer it in their menus; it is launched from anywhere else. */
  inMenus: Schema.optionalKey(Schema.Boolean),
  placement: Schema.optionalKey(PlacementRule),
  /** Dollars a run may spend before it asks me; 10 without it. */
  budget: Schema.optionalKey(Schema.Number.check(Schema.isBetween({ minimum: 1, maximum: 100 }))),
  /** Not exclusive on its target. */
  shared: Schema.optionalKey(Schema.Boolean),
  /**
   * The writes its **Function** steps make without asking me (`gitlab.add_labels`), once I approved
   * the workflow as it is on this machine (`WriteApprovals`). Every other write asks each time.
   */
  writes: Schema.optionalKey(Schema.Array(Schema.String)),
  steps: Steps,
  /** Output name → one reference. */
  outputs: Schema.optionalKey(Schema.Record(InputName, Schema.String)),
})
export type WorkflowDocument = typeof WorkflowDocument.Type

/** What a run spends before it asks me, when the document says nothing. */
export const DEFAULT_BUDGET = 10

/** How many items of an `each` are in flight at once, when it says nothing. */
export const DEFAULT_AT_ONCE = 3

/** The bounds of a workflow: steps in all, blocks inside blocks, items of an `each`, turns. */
export const LIMITS = { steps: 100, nesting: 4, items: 200, turns: 5 } as const

/** The blocks of steps a step holds, each with its path from the step (`cases.0.steps`). */
export const childrenOf = (
  step: Step,
): ReadonlyArray<{ readonly at: string; readonly steps: ReadonlyArray<Step> }> => {
  switch (step.kind) {
    case "if":
      return [
        ...step.cases.map((one, index) => ({ at: `cases.${index}.steps`, steps: one.steps })),
        ...(step.otherwise === undefined ? [] : [{ at: "otherwise", steps: step.otherwise }]),
      ]
    case "parallel":
      return step.branches.map((one, index) => ({
        at: `branches.${index}.steps`,
        steps: one.steps,
      }))
    case "each":
    case "repeat":
      return [{ at: "steps", steps: step.steps }]
    default:
      return []
  }
}

/** One step of a document, with where it is. */
export interface Placed {
  readonly step: Step
  /** Its dotted path in the document: `steps.1.steps.0`. */
  readonly at: string
  /** The blocks it is in, outermost first. */
  readonly within: ReadonlyArray<Step>
}

/** Every step of `steps`, depth first, in the order they are written. */
export const allSteps = (
  steps: ReadonlyArray<Step>,
  at = "steps",
  within: ReadonlyArray<Step> = [],
): ReadonlyArray<Placed> =>
  steps.flatMap((step, index) => {
    const here = `${at}.${index}`
    return [
      { step, at: here, within },
      ...childrenOf(step).flatMap((child) =>
        allSteps(child.steps, `${here}.${child.at}`, [...within, step]),
      ),
    ]
  })

/** `document` with each schema its inputs, code and questions refer to as it is in `schemas`. */
export const followDocument = (
  document: WorkflowDocument,
  schemas: ReadonlyArray<NamedSchema>,
): WorkflowDocument => {
  const all = (steps: ReadonlyArray<Step>): ReadonlyArray<Step> => steps.map(one)
  const one = (step: Step): Step => {
    switch (step.kind) {
      case "code":
        return step.outputs === undefined
          ? step
          : { ...step, outputs: followSpecs(step.outputs, schemas) }
      case "ask":
        return step.fields === undefined
          ? step
          : { ...step, fields: followSpecs(step.fields, schemas) }
      case "if":
        return {
          ...step,
          cases: step.cases.map((it) => ({ ...it, steps: all(it.steps) })),
          ...(step.otherwise === undefined ? {} : { otherwise: all(step.otherwise) }),
        }
      case "parallel":
        return { ...step, branches: step.branches.map((it) => ({ ...it, steps: all(it.steps) })) }
      case "each":
      case "repeat":
        return { ...step, steps: all(step.steps) }
      default:
        return step
    }
  }
  return {
    ...document,
    ...(document.inputs === undefined ? {} : { inputs: followSpecs(document.inputs, schemas) }),
    steps: all(document.steps),
  }
}

/** The types `document` says itself: of its inputs, of what its code gives, of what it asks. */
export const typesOf = (document: WorkflowDocument): ReadonlyArray<FieldType> =>
  [
    ...(document.inputs ?? []),
    ...allSteps(document.steps).flatMap(
      ({ step }): ReadonlyArray<{ readonly type: FieldType }> =>
        step.kind === "code"
          ? (step.outputs ?? [])
          : step.kind === "ask"
            ? (step.fields ?? [])
            : [],
    ),
  ].map((one) => one.type)

/** The event of mine `name` says, whole (`custom.build_finished`) or not; `null` without one. */
export const eventOf = (
  catalog: { readonly events?: ReadonlyArray<EventKind> },
  name: string,
): EventKind | null =>
  (catalog.events ?? []).find((one) => one.name === customEventName(name)) ?? null

// ——— Printing ———

/** A line holds an object or an array whole when it stays under this width, indentation included. */
const WIDTH = 100

const INDENT = "  "

const isObject = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

/** Whether `value` holds a `steps` key, at any depth: such a value is always broken into lines. */
const holdsSteps = (value: unknown): boolean => {
  if (Array.isArray(value)) return value.some(holdsSteps)
  if (!isObject(value)) return false
  return Object.entries(value).some(([key, inner]) => key === "steps" || holdsSteps(inner))
}

const inline = (value: unknown): string => {
  if (Array.isArray(value)) return `[${value.map(inline).join(", ")}]`
  if (isObject(value)) {
    const entries = Object.entries(value)
    if (entries.length === 0) return "{}"
    return `{ ${entries.map(([key, inner]) => `${JSON.stringify(key)}: ${inline(inner)}`).join(", ")} }`
  }
  return JSON.stringify(value)
}

/** `value` printed at `depth`, after `prefix` (a key) and before `suffix` (a comma) on its line. */
const printed = (value: unknown, depth: number, prefix: string, suffix: string): string => {
  const indent = INDENT.repeat(depth)
  const one = inline(value)
  const container = Array.isArray(value) || isObject(value)
  const fits = (indent + prefix + one + suffix).length < WIDTH && !holdsSteps(value)
  const forcedBreak = Array.isArray(value) && value.length > 0 && prefix === '"steps": '
  if (!container || (fits && !forcedBreak)) return `${indent}${prefix}${one}${suffix}`
  const entries: ReadonlyArray<readonly [string, unknown]> = Array.isArray(value)
    ? value.map((inner) => ["", inner] as const)
    : Object.entries(value as Record<string, unknown>).map(
        ([key, inner]) => [`${JSON.stringify(key)}: `, inner] as const,
      )
  if (entries.length === 0) return `${indent}${prefix}${one}${suffix}`
  const [open, close] = Array.isArray(value) ? ["[", "]"] : ["{", "}"]
  const lines = entries.map(([key, inner], index) =>
    printed(inner, depth + 1, key, index === entries.length - 1 ? "" : ","),
  )
  return `${indent}${prefix}${open}\n${lines.join("\n")}\n${indent}${close}${suffix}`
}

const encode = Schema.encodeSync(WorkflowDocument)

/**
 * The bytes of a workflow file, always the same for the same document: keys in the order of the
 * schema, absent fields left out, two spaces. An object or an array holds on one line when that
 * line stays under 100 characters, indentation included, and it holds no `steps`; otherwise it is
 * broken, one entry per line. A list of steps is always one step per line.
 */
export const printDocument = (document: WorkflowDocument): string =>
  `${printed(encode(document), 0, "", "")}\n`

const decode = Schema.decodeUnknownExit(WorkflowDocument)

/** The document a file's text holds, or `null` when it is not one. */
export const parseDocument = (text: string): WorkflowDocument | null => {
  let json: unknown
  try {
    json = JSON.parse(text)
  } catch {
    return null
  }
  const exit = decode(json)
  return exit._tag === "Success" ? exit.value : null
}
