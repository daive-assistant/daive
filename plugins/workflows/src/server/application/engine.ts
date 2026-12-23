import {
  type AskAnswer,
  type AskForm,
  adoptedRunOf,
  type CatalogSnapshot,
  checkValue,
  effectiveBindings,
  type FilterGrammar,
  type FilterSubject,
  filterMatches,
  isEnded,
  isStepEnded,
  issuePlace,
  issueText,
  isTextKey,
  type LabelledRef,
  launchableIn,
  literal,
  lowestTrust,
  parseFilter,
  parseSubjectKey,
  type ResolvedInput,
  type Run,
  type RunStepHead,
  renderTemplate,
  type TargetRef,
  type Text,
  type Trust,
  type TrustedValue,
  textOf,
  type Usage,
  VARIABLES_HEAD,
  type Value,
  variableTrust,
  WORKSPACE_KIND,
} from "@daive/sdk/contracts"
import { RunFailed, type RunScope } from "@daive/sdk/server"
import { Clock, Data, Effect, Exit, Option, Result, Semaphore, Stream } from "effect"
import { WorkflowsMessages } from "../../messages.ts"
import {
  type ActionStep,
  type AskStep,
  allSteps,
  type BlockStep,
  type CodeStep,
  DEFAULT_AT_ONCE,
  DEFAULT_BUDGET,
  type EachStep,
  type EventStep,
  type FunctionStep,
  type Given,
  type IfStep,
  isBlock,
  LIMITS,
  type ParallelStep,
  type RepeatStep,
  type Step,
  spanMs,
  type WaitStep,
  type WorkflowDocument,
} from "../../shared/document.ts"
import {
  childTrust,
  conditionSubject,
  gathered,
  grammarOf,
  knownAt,
  knownInside,
  REF,
  type Ref,
  readsVariables,
  refOf,
  refText,
  resolve,
  type Trusted,
  valueAt,
  waitGrammarOf,
} from "../../shared/refs.ts"
import { outputsOf } from "../domain/defs.ts"
import { keepable, printOf } from "../domain/fates.ts"

/**
 * The engine of a workflow: one recursive function, replayed on the run's step journal. `start`,
 * `resume` and `reattach` are this same function: what the journal says is over is read back, not
 * done again (an action's child is found again by its step, `once`), a question asked before is
 * the same question, and a write that may have left (`sending`) is never sent again in silence.
 * The journal, the questions and the waking up are the core's; the plugin only interprets.
 */

const text = WorkflowsMessages.text

/** The key of the head that holds the « Go on » top-ups of the budget. */
export const BUDGET_KEY = "$budget"

/** The run's wait while some of its leaves wait (children, a time, a state). */
export const STEPS_WAIT = "steps"

/**
 * What an action's or a function's head keeps in `took` once I said to act on a target named by
 * text written by others: a replay reads it back instead of asking again.
 */
const ACTS = "act"

/**
 * What a code's head keeps in `took` once its process started: cut there, what it did is not
 * known, and a replay asks me instead of running it again in silence.
 */
const RAN = "ran"

/** How often a wait on a state reads its target again, when no event about it woke it before. */
export const WAIT_EVERY_MS = 2 * 60_000

/**
 * How long a nap lasts at most before it looks at the time again: a nap is told by the clock of
 * the wall, so that a laptop that slept (or a sandbox's clock moved on) wakes it at once.
 */
const NAP_STEP_MS = 5_000

/** The delays before each new try of a read that failed. */
const RETRY_DELAYS = ["10 seconds", "1 minute", "5 minutes"] as const

/** A step failed: its head says so; `ifFails` decides whether its block goes on. */
class StepFailure extends Data.TaggedError("StepFailure")<{
  readonly message: Text
  readonly state: "failed" | "stopped"
}> {}

/** A step failed and its block stops there: up to the run, which fails with why. */
class StepStop extends Data.TaggedError("StepStop")<{ readonly message: Text }> {}

/** I said « Stop here » to the budget's question: the run ends. */
class BudgetStop extends Data.TaggedError("BudgetStop")<Record<never, never>> {}

/** The step `Reuse.until` names is over: the try ends there, as a run that succeeded. */
class EndHere extends Data.TaggedError("EndHere")<Record<never, never>> {}

/** What a step reads of another: one of its outputs, `ok` or `error`; `null`: nothing. */
interface Reader {
  (output: string): Trusted | null
  /** The one step it reads; `null` when it gathers those of an `each`. */
  readonly key: string | null
}

/** Where steps run: their keys' prefix, their block, the item and the turn they see. */
interface Frame {
  readonly prefix: string
  readonly parent: string | null
  readonly item: Trusted | null
  readonly turn: number | null
  /** What a step may read of the steps before it, by id. */
  readonly readers: Map<string, Reader>
  /**
   * Whether every step before, in this sequence, was kept from the run `Reuse` names: the next
   * one may be kept too. The first that runs makes it false for what follows.
   */
  keeping: boolean
}

/** The workflow's target as the run began: its reference and its fields with their trust. */
export interface WorkflowTarget {
  readonly ref: LabelledRef
  readonly fields: Readonly<Record<string, Trusted>>
}

/** Every reference of a message, in order, each replaced by a name of its own. */
const placeholdersOf = (message: string) => {
  const refs: Array<Ref> = []
  const template = message.replace(REF, (_, name: string) => `{{ r${refs.push(refOf(name)) - 1} }}`)
  return { template, refs }
}

export interface EngineInput {
  readonly scope: RunScope
  readonly document: WorkflowDocument
  /**
   * The catalog of now: the actions' outputs and effects, the functions' effects. Its `variables`
   * are those the run keeps, as they were when it began.
   */
  readonly catalog: CatalogSnapshot
  readonly target: WorkflowTarget | null
  /**
   * The fields of the target `ref` as the catalog reads it now (never the run's stores, which
   * would mark the run `readOutside`), with their trust; `null` when it cannot be read.
   */
  readonly readTarget: (ref: TargetRef) => Effect.Effect<Readonly<Record<string, Trusted>> | null>
  /** Ends at the first event about `ref` dispatched after the time `since`. */
  readonly nextEvent: (ref: TargetRef, since: number) => Effect.Effect<void>
  /** Another run as it is now (a kept step's, an adopted one); `null` when it cannot be read. */
  readonly readRun: (id: string) => Effect.Effect<Run | null>
  /** Runs the code of a step (`StepCode` of Scripts); `null` in a project without Scripts. */
  readonly runCode: ((code: CodeOfStep) => Effect.Effect<CodeOutputs, RunFailed>) | null
  /** The writes I approved with this workflow: a function step makes them without asking. */
  readonly allowedWrites: ReadonlySet<string>
}

type CodeOutputs = Readonly<Record<string, Value>>

/** The code of a step as it begins: the step, its key in the run, and what it is given. */
export interface CodeOfStep {
  readonly step: CodeStep
  readonly key: string
  readonly inputs: Readonly<Record<string, Value>>
  /** Run just before its process starts. */
  readonly starting: Effect.Effect<void>
}

/** How a leaf ended: done with its outputs, kept from another run, or skipped. */
type Outcome =
  | {
      readonly _tag: "kept"
      readonly head: RunStepHead
      readonly inputs: Readonly<Record<string, Trusted>>
      readonly outputs: Readonly<Record<string, Trusted>>
    }
  | {
      readonly _tag: "done"
      readonly outputs: Readonly<Record<string, Trusted>>
      readonly patch?: Partial<RunStepHead>
      /** A child's usage, added to the run's once the head says done. */
      readonly usage?: Usage | null
    }
  | { readonly _tag: "skipped" }

const isTargetValue = (value: Value): value is { readonly kind: string; readonly id: string } =>
  typeof value === "object" &&
  value !== null &&
  !Array.isArray(value) &&
  typeof (value as Record<string, unknown>).kind === "string" &&
  typeof (value as Record<string, unknown>).id === "string"

const textValue = (message: Text): string => (isTextKey(message) ? message.key : message.literal)

/** What a condition reads of a value. */
/** The answer's name of a choice `name`, labelled. */
const choice = (name: string, label: Text) => ({ name, label })

/** A question with choices only. */
const formOf = (title: Text, choices: ReadonlyArray<{ name: string; label: Text }>): AskForm => ({
  title,
  show: null,
  fields: [],
  choices,
})

/**
 * Runs the workflow `document` for the run of `scope`, from what its journal holds: the steps it
 * says are over are read back; what was cut goes on. Ends with the workflow's outputs, or fails the
 * run with the reason of the step that stopped it.
 */
export const runEngine = (input: EngineInput): Effect.Effect<void, RunFailed> =>
  Effect.gen(function* () {
    const {
      scope,
      document,
      catalog,
      target,
      readTarget,
      nextEvent,
      readRun,
      runCode,
      allowedWrites,
    } = input
    const heads = new Map(yield* scope.steps.all)
    const outputs = new Map<string, Readonly<Record<string, TrustedValue>>>()
    /** Writes a dry run held back: what reads them stops the try. */
    const heldBack = new Set<string>()
    /** The live cost of the children still working, by step. */
    const live = new Map<string, number>()
    /** The leaves that wait now, by key, with their title. */
    const waiting = new Map<string, string>()
    const budgetLock = yield* Semaphore.make(1)
    const reuse = scope.run.request.reuse ?? null
    const reuseItems = reuse?.items ?? null

    const put = (head: RunStepHead) =>
      Effect.suspend(() => {
        heads.set(head.key, head)
        return scope.steps.put(head)
      })

    const now = Clock.currentTimeMillis

    /** The steps a `wait` names as its `fresh.since`: they keep the target's fields as they begin. */
    const sinceIds = new Set(
      allSteps(document.steps).flatMap(({ step }) =>
        step.kind === "wait" && step.fresh !== undefined ? [step.fresh.since] : [],
      ),
    )

    /** Sleeps until the wall clock says `at`, looking at it again every few seconds. */
    const napUntil = (at: number) =>
      Effect.gen(function* () {
        while (true) {
          const left = at - (yield* now)
          if (left <= 0) return
          yield* Effect.sleep(Math.min(left, NAP_STEP_MS))
        }
      })

    /**
     * The workflow's target read again now: its open data sources read it first (`refreshRow`,
     * which marks nothing), then the catalog. `followed: false` when no source holds it.
     */
    const readAgain = (ref: TargetRef) =>
      Effect.gen(function* () {
        const followed = yield* scope.stores.refreshRow(ref.kind, ref.id)
        const fields = yield* readTarget(ref)
        return { followed, fields }
      })

    /** The target's fields as a step begins, for a later `fresh`; `null` without a target. */
    const seenNow = Effect.gen(function* () {
      if (target === null) return null
      const read = yield* Effect.option(readAgain(target.ref))
      const fields = Option.isSome(read) ? read.value.fields : yield* readTarget(target.ref)
      if (fields === null) return null
      return Object.fromEntries(Object.entries(fields).map(([name, one]) => [name, one.value]))
    })

    // ——— Waiting leaves ———

    const told = (count: number, first: string | undefined) =>
      count === 0
        ? scope.unwait(STEPS_WAIT)
        : scope.wait({
            id: STEPS_WAIT,
            forMe: false,
            reason:
              count === 1 && first !== undefined
                ? text("wait.step", { step: first })
                : text("wait.steps", { count }),
          })

    /**
     * `effect`, while the leaf `key` waits: the run is `waiting` as long as one leaf is. A body cut
     * (Daive stops) leaves the wait as it was, as the core's own sleep does: the run stays
     * `waiting`, and is reattached after a restart instead of being interrupted.
     */
    const whileWaiting = <A, E, R>(key: string, title: Text, effect: Effect.Effect<A, E, R>) =>
      Effect.acquireUseRelease(
        Effect.suspend(() => {
          waiting.set(key, textValue(title))
          return told(waiting.size, waiting.values().next().value)
        }),
        () => effect,
        (_, exit) =>
          Effect.suspend(() => {
            if (Exit.hasInterrupts(exit)) return Effect.void
            waiting.delete(key)
            return told(waiting.size, waiting.values().next().value)
          }),
      )

    // ——— Values ———

    const loadOutputs = (key: string) =>
      Effect.gen(function* () {
        if (outputs.has(key)) return
        const read = yield* scope.steps.read(key)
        outputs.set(key, read.outputs ?? {})
      })

    /**
     * The last step that ended well in the session the step of a key opened: the outputs of the
     * first are its own from then on (rule 7 of `refs.ts`), whatever frame reads them.
     */
    const wentOn = new Map<string, string>()

    /** `key`, done, went on in the session `opener` opened; the last to end wins, replayed too. */
    const goneOn = (opener: string, key: string) => {
      const before = heads.get(wentOn.get(opener) ?? "")?.endedAt ?? 0
      if ((heads.get(key)?.endedAt ?? 0) >= before) wentOn.set(opener, key)
    }

    /** What the step `key` gives a reader: `ok`, `error`, or one of its outputs. */
    const readerOf = (key: string, touched: Set<string>): Reader => {
      const read = (output: string): Trusted | null => {
        const head = heads.get(key)
        if (head === undefined) return null
        if (output === "ok") return { value: head.state === "done", trust: "own" }
        if (output === "error") {
          return { value: head.error === null ? null : textValue(head.error), trust: "own" }
        }
        if (heldBack.has(key)) {
          touched.add(key)
          return null
        }
        return outputs.get(wentOn.get(key) ?? key)?.[output] ?? null
      }
      return Object.assign(read, { key })
    }

    const variablesReadable = readsVariables(document)

    /** The keys a reading touched that a dry run held back. */
    const touched = new Set<string>()

    const readRef = (frame: Frame, ref: Ref): Trusted | null => {
      if (ref.head === VARIABLES_HEAD && variablesReadable) {
        const [name, ...rest] = ref.path
        const found = catalog.variables.find((one) => one.name === name)
        return found === undefined
          ? null
          : { value: valueAt(found.value, rest), trust: variableTrust(found) }
      }
      switch (ref.head) {
        case "input": {
          const [name, ...rest] = ref.path
          const found = scope.inputs.find((one) => one.name === name)
          return found === undefined
            ? null
            : { value: valueAt(found.value, rest), trust: found.trust }
        }
        case "target": {
          if (target === null) return null
          const [field, ...rest] = ref.path
          if (field === undefined) return { value: { ...target.ref }, trust: "own" }
          const found = target.fields[field]
          return found === undefined
            ? null
            : { value: valueAt(found.value, rest), trust: found.trust }
        }
        case "item":
          return frame.item === null
            ? null
            : { value: valueAt(frame.item.value, ref.path), trust: frame.item.trust }
        case "turn":
          return frame.turn === null ? null : { value: frame.turn, trust: "own" }
        default: {
          const reader = frame.readers.get(ref.head)
          const [output, ...rest] = ref.path
          if (reader === undefined || output === undefined) return null
          const found = reader(output)
          return found === null ? null : { value: valueAt(found.value, rest), trust: found.trust }
        }
      }
    }

    /** `given` as it stands now; fails when it reads what a dry run held back. */
    const resolveGiven = (frame: Frame, given: Given, step: Step) =>
      Effect.suspend(() => {
        touched.clear()
        const found = resolve(given, (ref) => readRef(frame, ref))
        return touched.size === 0
          ? Effect.succeed(found)
          : Effect.fail(
              new StepFailure({
                message: text("step.heldBack", { step: step.label ?? step.id }),
                state: "failed",
              }),
            )
      })

    /** Every input of an action, a function or a code, resolved; an empty one fills nothing. */
    const inputsOf = (frame: Frame, step: ActionStep | FunctionStep | CodeStep | EventStep) =>
      Effect.gen(function* () {
        const given: Record<string, Trusted> = {}
        for (const [name, one] of Object.entries(step.inputs ?? {})) {
          const found = yield* resolveGiven(frame, one, step)
          if (found.value !== null) given[name] = found
        }
        return given
      })

    /**
     * The message of a step that goes on in a session, as Claude reads it: its references written
     * in, what others wrote fenced as in a prompt (`renderTemplate`).
     */
    const messageOf = (frame: Frame, step: ActionStep) =>
      Effect.gen(function* () {
        const { template, refs } = placeholdersOf(step.message ?? "")
        const given: Array<ResolvedInput> = []
        for (const [index, ref] of refs.entries()) {
          const found = yield* resolveGiven(frame, refText(ref.text), step)
          const value = textOf(found.value)
          given.push({ name: `r${index}`, value, source: "typed", trust: found.trust })
        }
        const message = renderTemplate(template, given).text
        if (message.trim() === "") {
          return yield* new StepFailure({ message: text("step.messageEmpty"), state: "failed" })
        }
        return { value: message, trust: lowestTrust(given.map((one) => one.trust)) }
      })

    /** The key of the step that opened the session `step` goes on in, and the run that holds it. */
    const openedBy = (frame: Frame, session: string) =>
      Effect.gen(function* () {
        const key = frame.readers.get(session)?.key ?? null
        const head = key === null ? undefined : heads.get(key)
        if (key === null || head?.state !== "done" || head.run === null) {
          return yield* new StepFailure({
            message: text("step.sessionNotOpen", { step: session }),
            state: "failed",
          })
        }
        return { key, run: head.run }
      })

    // ——— Heads ———

    const begin = (
      key: string,
      step: Step,
      frame: Frame,
      mine: RunStepHead | undefined,
      inputs: Readonly<Record<string, Trusted>>,
      print: string,
    ) =>
      Effect.gen(function* () {
        const head: RunStepHead = {
          key,
          parent: frame.parent,
          title: literal(step.label ?? step.id),
          detail: null,
          state: "working",
          run: mine?.run ?? null,
          startedAt: mine?.startedAt ?? (yield* now),
          endedAt: null,
          error: null,
          print,
          keptFrom: null,
          costUsd: null,
          took: mine?.took ?? null,
          seen: mine?.seen ?? (sinceIds.has(step.id) ? yield* seenNow : null),
        }
        yield* put(head)
        const written = mine === undefined ? undefined : (yield* scope.steps.read(key)).inputs
        if (written === undefined) {
          yield* scope.steps
            .values(key, "inputs", inputs)
            .pipe(
              Effect.mapError(
                (tooLarge) => new StepFailure({ message: tooLarge.message, state: "failed" }),
              ),
            )
        }
        return head
      })

    const blankHead = (key: string, step: Step, frame: Frame, at: number): RunStepHead => ({
      key,
      parent: frame.parent,
      title: literal(step.label ?? step.id),
      detail: null,
      state: "working",
      run: null,
      startedAt: at,
      endedAt: null,
      error: null,
      print: "",
      keptFrom: null,
      costUsd: null,
      took: null,
      seen: null,
    })

    const end = (key: string, patch: Partial<RunStepHead>) =>
      Effect.gen(function* () {
        const head = heads.get(key)
        if (head === undefined) return
        yield* put({ ...head, endedAt: yield* now, ...patch })
      })

    /** A head ended badly: the run stops there unless the step says `continue`. */
    const afterEnd = (step: Step, head: RunStepHead) =>
      head.state === "failed" || head.state === "stopped"
        ? step.ifFails === "continue"
          ? Effect.void
          : Effect.fail(new StepStop({ message: head.error ?? text("step.failed") }))
        : Effect.void

    // ——— What is kept ———

    /**
     * The heads of the run `Reuse.run` names, read once; and whether its writes left for real (a
     * dry run's were held: none of them is kept).
     */
    const reused = yield* Effect.cached(
      Effect.gen(function* () {
        if (reuse?.run == null) return { heads: new Map<string, RunStepHead>(), writes: false }
        const heads = yield* scope.steps
          .of(reuse.run)
          .pipe(Effect.orElseSucceed(() => new Map<string, RunStepHead>()))
        const run = yield* readRun(reuse.run)
        return { heads, writes: run !== null && !run.grant.shadow }
      }),
    )

    /** What the action of `step` gave in the run `run`, with the trust of each output. */
    const outputsOfRun = (step: ActionStep, run: Run): Record<string, Trusted> => {
      const subject = parseSubjectKey(step.action)
      const action = subject === null ? null : launchableIn(catalog, subject)
      const given: Record<string, Trusted> = {}
      for (const [name, value] of Object.entries(run.outputs)) {
        const spec = action?.outputs.find((one) => one.name === name)
        given[name] = { value, trust: childTrust(spec?.trust ?? "own", run.readOutside) }
      }
      return given
    }

    /** The head of a step kept from `keptFrom`: done, as `from` (the head it stands for) was. */
    const keptHead = (
      key: string,
      step: Step,
      frame: Frame,
      print: string,
      from: RunStepHead | null,
      run: string | null,
      keptFrom: string,
      at: number,
    ): RunStepHead => ({
      key,
      parent: frame.parent,
      title: literal(step.label ?? step.id),
      detail: from?.detail ?? null,
      state: "done",
      run,
      startedAt: from?.startedAt ?? at,
      endedAt: from?.endedAt ?? at,
      error: null,
      print,
      keptFrom,
      // Paid by the run it was kept from: nothing of this run's budget.
      costUsd: null,
      took: null,
      seen: from?.seen ?? null,
    })

    /**
     * The step `key`, kept instead of run: the finished run `Reuse.adopt` names for it, or its head
     * in the run `Reuse.run` names, done with the same print. An action gives its run's outputs
     * again; a read, a question, a wait and a write give back the outputs that run wrote for the
     * step, with their trust. A failed step is never kept; a kept write is not sent again. `null`:
     * it runs.
     */
    const keptFor = (key: string, step: Step, frame: Frame, print: string) =>
      Effect.gen(function* () {
        if (reuse === null) return null
        const at = yield* now
        const adopted = step.kind === "action" ? reuse.adopt[key] : undefined
        if (adopted !== undefined && step.kind === "action") {
          const run = yield* readRun(adopted)
          if (run === null || run.status !== "succeeded") return null
          return {
            head: keptHead(key, step, frame, print, null, run.id, run.id, at),
            outputs: outputsOfRun(step, run),
          }
        }
        if (reuse.run === null || !keepable(step)) return null
        const { heads: before, writes } = yield* reused
        const from = before.get(key)
        if (from === undefined || from.state !== "done" || from.print !== print) return null
        const keptFrom = from.keptFrom ?? reuse.run
        if (step.kind === "action") {
          if (from.run === null) return null
          const run = yield* readRun(from.run)
          if (run === null || run.status !== "succeeded") return null
          return {
            head: keptHead(key, step, frame, print, from, run.id, keptFrom, at),
            outputs: outputsOfRun(step, run),
          }
        }
        const write =
          step.kind === "function" &&
          catalog.functions.find((one) => one.id === step.function)?.effect === "write"
        // A dry run's writes were held: none of them left, so none is kept.
        if (write && !writes) return null
        // Nor is a code's result: what it wrote was held too.
        if (step.kind === "code" && !writes) return null
        // Nor an event's: no automation started on the one a dry run recorded.
        if (step.kind === "event" && !writes) return null
        const values = yield* Effect.option(scope.steps.valuesOf(reuse.run, key))
        // Values that cannot be read run the step again, except a write: never sent twice.
        if (Option.isNone(values) && !write) return null
        const outputs = Option.isNone(values) ? {} : (values.value.outputs ?? {})
        const head = keptHead(key, step, frame, print, from, null, keptFrom, at)
        return {
          head: write ? { ...head, detail: text("step.alreadySent") } : head,
          outputs,
        }
      })

    /**
     * `step`, kept when every step before it in its sequence was and `keptFor` finds it; else it
     * runs, and so does everything after it in its sequence.
     */
    const keepOrRun = (
      key: string,
      step: Step,
      frame: Frame,
      print: string,
      inputs: Readonly<Record<string, Trusted>>,
    ) =>
      Effect.gen(function* () {
        const kept = frame.keeping ? yield* keptFor(key, step, frame, print) : null
        if (kept === null) {
          frame.keeping = false
          return null
        }
        const outcome: Outcome = { _tag: "kept", head: kept.head, inputs, outputs: kept.outputs }
        return outcome
      })

    /** What a step is given, as its print counts it: the values alone, and its target. */
    const valuesOf = (
      inputs: Readonly<Record<string, Trusted>>,
      targets: ReadonlyArray<TargetRef>,
    ): Value => ({
      inputs: Object.fromEntries(Object.entries(inputs).map(([name, one]) => [name, one.value])),
      targets: targets.map((ref) => ({ kind: ref.kind, id: ref.id })),
    })

    // ——— The budget ———

    const budget = document.budget ?? DEFAULT_BUDGET

    /** Spent: what the ended children cost, and what those still working cost so far. */
    const spent = () => {
      let sum = 0
      for (const head of heads.values()) if (head.key !== BUDGET_KEY) sum += head.costUsd ?? 0
      for (const cost of live.values()) sum += cost
      return sum
    }

    /** Before a child leaves: past the budget, it asks me whether to go on. */
    const checkBudget = budgetLock.withPermits(1)(
      Effect.gen(function* () {
        while (true) {
          const allowed = Number(heads.get(BUDGET_KEY)?.seen?.budget ?? budget)
          const used = spent()
          if (used < allowed) return
          const answer = yield* scope.ask({
            id: `${BUDGET_KEY}:${allowed}`,
            form: formOf(text("ask.budget", { spent: used, budget: allowed }), [
              choice("stop", text("ask.stopHere")),
              choice("go", text("ask.goOn")),
            ]),
          })
          if (answer?.choice !== "go") {
            yield* scope.limitReached("cost")
            return yield* new BudgetStop()
          }
          const at = yield* now
          yield* put({
            key: BUDGET_KEY,
            parent: null,
            title: text("step.budget"),
            detail: null,
            state: "done",
            run: null,
            startedAt: at,
            endedAt: at,
            error: null,
            print: "",
            keptFrom: null,
            costUsd: null,
            took: null,
            seen: { budget: allowed + budget },
          })
        }
      }),
    )

    // ——— Questions ———

    const ask = (id: string, form: AskForm, withdrawn?: Effect.Effect<void>) =>
      scope.ask(withdrawn === undefined ? { id, form } : { id, form, withdrawn })

    /** A target named by text written by others, with nobody of mine behind the run: asks first. */
    const mayActOn = (key: string, found: Trusted) =>
      Effect.gen(function* () {
        if (found.trust !== "outside" || scope.behind === "me") return true
        const label = textOf((found.value as { readonly label?: Value }).label ?? found.value)
        const answer = yield* ask(
          `${key}:target`,
          formOf(text("ask.namedByOthers", { target: label }), [
            choice("act", text("ask.actOnIt")),
            choice("skip", text("ask.skipIt")),
          ]),
        )
        return answer?.choice === "act"
      })

    /** The target a step names (`null`: the workflow's), and what named it. */
    const targetOf = (frame: Frame, step: ActionStep | FunctionStep) =>
      Effect.gen(function* () {
        if (step.target === undefined) {
          return { ref: null as TargetRef | null, found: null as Trusted | null }
        }
        const found = yield* resolveGiven(frame, step.target, step)
        if (!isTargetValue(found.value)) {
          return yield* new StepFailure({
            message: text("step.noTarget", { ref: step.target }),
            state: "failed",
          })
        }
        const ref: TargetRef = { kind: found.value.kind, id: found.value.id }
        return { ref, found: found as Trusted | null }
      })

    /**
     * Whether the step may act on what named its target (`mayActOn`); `true` for the workflow's. My
     * yes is kept in its head (`took: "act"`), and a step that already launched its child had it: a
     * replay reads it back, and never asks again a question the core forgot once answered.
     */
    const actsOn = (key: string, named: { readonly found: Trusted | null }) =>
      Effect.gen(function* () {
        if (named.found === null) return true
        const head = heads.get(key)
        if (head !== undefined && (head.took === ACTS || head.run !== null)) return true
        const acts = yield* mayActOn(key, named.found)
        const now = heads.get(key)
        if (acts && now !== undefined) yield* put({ ...now, took: ACTS })
        return acts
      })

    // ——— Children ———

    const childNow = (id: string) =>
      Effect.map(Stream.runHead(scope.children.follow(id)), Option.getOrNull)

    /** Follows the child `id` until it ended or was interrupted, its cost counted as it goes. */
    const followChild = (key: string, title: Text, id: string) =>
      whileWaiting(
        key,
        title,
        scope.children.follow(id).pipe(
          Stream.tap((run) =>
            Effect.sync(() => {
              live.set(key, run.usage?.costUsd ?? 0)
            }),
          ),
          Stream.takeUntil((run) => isEnded(run.status) || run.status === "interrupted"),
          Stream.runLast,
          Effect.map(Option.getOrNull),
        ),
      )

    /** The name of the attempt after `child`: `key~2`, `key~3`. */
    const nextAttempt = (key: string, child: Run) => {
      const step = child.launchedBy._tag === "Run" ? child.launchedBy.step : key
      const n = Number(/~(\d+)$/.exec(step)?.[1] ?? "1")
      return `${key}~${n + 1}`
    }

    const actionBody = (
      step: ActionStep,
      frame: Frame,
      key: string,
      mine: RunStepHead | undefined,
    ): Effect.Effect<Outcome, StepFailure | BudgetStop> =>
      Effect.gen(function* () {
        const subject = parseSubjectKey(step.action)
        const action = subject === null ? null : launchableIn(catalog, subject)
        if (subject === null || action === null) {
          return yield* new StepFailure({
            message: text("step.actionGone", { action: step.action }),
            state: "failed",
          })
        }
        const opened = step.session === undefined ? null : yield* openedBy(frame, step.session)
        // What its head and its last try show it was given: the message, as it was sent.
        const inputs =
          opened === null
            ? yield* inputsOf(frame, step)
            : { message: yield* messageOf(frame, step) }
        const named = yield* targetOf(frame, step)
        const takesTarget =
          opened === null &&
          target !== null &&
          effectiveBindings(action).some(
            (binding) =>
              binding.kind === target.ref.kind ||
              (binding.kind === "*" && target.ref.kind !== WORKSPACE_KIND),
          )
        const targets: ReadonlyArray<TargetRef> =
          named.ref !== null
            ? [named.ref]
            : takesTarget && target !== null
              ? [{ kind: target.ref.kind, id: target.ref.id }]
              : []
        const print = printOf(step, catalog, valuesOf(inputs, targets))
        if (mine === undefined) {
          const kept = yield* keepOrRun(key, step, frame, print, inputs)
          if (kept !== null) return kept
        }
        const head = yield* begin(key, step, frame, mine, inputs, print)
        if (!(yield* actsOn(key, named))) return { _tag: "skipped" }
        const { message } = inputs
        const asked =
          opened === null || message === undefined
            ? { targets, inputs }
            : {
                targets: [],
                inputs: {},
                continues: {
                  run: opened.run,
                  message: textOf(message.value),
                  outside: message.trust === "outside",
                },
              }
        const launch = (name: string) =>
          Effect.gen(function* () {
            yield* checkBudget
            const child = yield* scope.children
              .launch({ subject, ...asked, place: "parent", step: name, once: true })
              .pipe(
                Effect.mapError(
                  (refused) => new StepFailure({ message: refused.message, state: "failed" }),
                ),
              )
            yield* put({ ...(heads.get(key) ?? head), state: "working", run: child.id })
            return child
          })

        let child: Run | null = head.run === null ? null : yield* childNow(head.run)
        if (child === null) child = yield* launch(key)
        while (true) {
          const ended: Run | null = yield* followChild(key, head.title, child.id)
          if (ended === null) {
            return yield* new StepFailure({ message: text("step.childLost"), state: "failed" })
          }
          if (ended.status === "succeeded") {
            live.delete(key)
            const given: Record<string, Trusted> = {}
            for (const [name, value] of Object.entries(ended.outputs)) {
              const spec = action.outputs.find((one) => one.name === name)
              given[name] = { value, trust: childTrust(spec?.trust ?? "own", ended.readOutside) }
            }
            return {
              _tag: "done",
              outputs: given,
              patch: { run: ended.id, costUsd: ended.usage?.costUsd ?? null },
              usage: ended.usage,
            }
          }
          if (ended.status !== "interrupted") {
            live.delete(key)
            return yield* new StepFailure({
              message: ended.error ?? text("step.childEnded", { status: ended.status }),
              state: ended.status === "cancelled" ? "stopped" : "failed",
            })
          }
          // Paused, or cut: it asks me, and the question goes when the child goes on elsewhere.
          yield* put({ ...(heads.get(key) ?? head), state: "needsMe", run: ended.id })
          const paused: Run = ended
          const answer = yield* ask(
            `${key}:paused`,
            formOf(text("ask.paused", { step: textValue(head.title) }), [
              choice("resume", text("ask.resumeIt")),
              choice("fail", text("ask.treatAsFailed")),
            ]),
            scope.children.follow(paused.id).pipe(
              Stream.filter((run) => run.status !== "interrupted"),
              Stream.runHead,
              Effect.asVoid,
            ),
          )
          yield* put({ ...(heads.get(key) ?? head), state: "working" })
          if (answer === null) continue
          if (answer.choice !== "resume") {
            live.delete(key)
            return yield* new StepFailure({
              message: text("step.treatedAsFailed"),
              state: "failed",
            })
          }
          const resumed = yield* Effect.exit(scope.children.resume(paused.id))
          // A kind that cannot take it up again starts a new try.
          child = Exit.isSuccess(resumed) ? paused : yield* launch(nextAttempt(key, paused))
        }
      })

    // ——— Functions ———

    const functionBody = (
      step: FunctionStep,
      frame: Frame,
      key: string,
      mine: RunStepHead | undefined,
    ): Effect.Effect<Outcome, StepFailure> =>
      Effect.gen(function* () {
        const fn = catalog.functions.find((one) => one.id === step.function)
        if (fn === undefined) {
          return yield* new StepFailure({
            message: text("step.functionGone", { function: step.function }),
            state: "failed",
          })
        }
        const inputs = yield* inputsOf(frame, step)
        const named = yield* targetOf(frame, step)
        const print = printOf(
          step,
          catalog,
          valuesOf(inputs, named.ref === null ? [] : [named.ref]),
        )
        if (mine === undefined) {
          const kept = yield* keepOrRun(key, step, frame, print, inputs)
          if (kept !== null) return kept
        }
        const head = yield* begin(key, step, frame, mine, inputs, print)
        if (!(yield* actsOn(key, named))) return { _tag: "skipped" }
        const values = Object.fromEntries(
          Object.entries(inputs).map(([name, one]) => [name, one.value]),
        )
        const request = {
          function: fn.id,
          ...(named.ref === null ? {} : { target: named.ref }),
          inputs: values,
        }
        const failed = (message: Text) => new StepFailure({ message, state: "failed" })
        if (fn.effect !== "write") {
          let attempt = 0
          while (true) {
            const exit = yield* Effect.exit(scope.call(request))
            if (Exit.isSuccess(exit)) return { _tag: "done", outputs: exit.value.outputs }
            const error = Option.getOrNull(Exit.findErrorOption(exit))
            const delay = RETRY_DELAYS[attempt]
            if (error === null || attempt >= (step.retries ?? 0) || delay === undefined) {
              return yield* failed(error?.message ?? text("step.failed"))
            }
            attempt += 1
            yield* Effect.sleep(delay)
          }
        }
        // A write: the core's card, unless I approved it with the workflow; `sending` is on the disk
        // before it leaves, so that a restart never sends it again in silence.
        const called = yield* scope
          .call({
            ...request,
            ...(allowedWrites.has(fn.id) ? { approved: true } : {}),
            leaving: put({ ...(heads.get(key) ?? head), state: "sending" }),
          })
          .pipe(Effect.mapError((error) => failed(error.message)))
        if (!called.sent) heldBack.add(key)
        return { _tag: "done", outputs: called.outputs }
      })

    // ——— Code ———

    const codeBody = (
      step: CodeStep,
      frame: Frame,
      key: string,
      mine: RunStepHead | undefined,
    ): Effect.Effect<Outcome, StepFailure> =>
      Effect.gen(function* () {
        const failed = (message: Text) => new StepFailure({ message, state: "failed" })
        if (runCode === null) return yield* failed(text("issue.codeNoScripts"))
        const inputs = yield* inputsOf(frame, step)
        const print = printOf(step, catalog, valuesOf(inputs, target === null ? [] : [target.ref]))
        if (mine === undefined) {
          const kept = yield* keepOrRun(key, step, frame, print, inputs)
          if (kept !== null) return kept
        }
        const head = yield* begin(key, step, frame, mine, inputs, print)
        const given = yield* runCode({
          step,
          key,
          inputs: Object.fromEntries(
            Object.entries(inputs).map(([name, one]) => [name, one.value]),
          ),
          starting: put({ ...(heads.get(key) ?? head), took: RAN }),
        }).pipe(Effect.mapError((error) => failed(error.message)))
        // What it gives is no safer than what it was given, or than what the run read by now.
        const now = yield* readRun(scope.run.id)
        const trust = lowestTrust([
          ...Object.values(inputs).map((one) => one.trust),
          now === null || now.readOutside ? "outside" : "own",
        ])
        return {
          _tag: "done",
          outputs: Object.fromEntries(
            Object.entries(given).map(([name, value]) => [name, { value, trust }]),
          ),
        }
      })

    /** A code cut while it ran: whether I say to run it again, or to go on without it. */
    const codeAgain = (step: Step, key: string) =>
      Effect.map(
        ask(
          `${key}:cut`,
          formOf(text("ask.codeCut", { step: step.label ?? step.id }), [
            choice("again", text("ask.runAgain")),
            choice("skip", text("ask.skipIt")),
          ]),
        ),
        (answer) => answer?.choice === "again",
      )

    /** Records an event of mine, once for this step of this run, whatever cuts and replays it. */
    const eventBody = (
      step: EventStep,
      frame: Frame,
      key: string,
      mine: RunStepHead | undefined,
    ): Effect.Effect<Outcome, StepFailure> =>
      Effect.gen(function* () {
        const inputs = yield* inputsOf(frame, step)
        const print = printOf(step, catalog, valuesOf(inputs, []))
        if (mine === undefined) {
          const kept = yield* keepOrRun(key, step, frame, print, inputs)
          if (kept !== null) return kept
        }
        yield* begin(key, step, frame, mine, inputs, print)
        yield* scope
          .record({
            name: step.event,
            inputs: Object.fromEntries(
              Object.entries(inputs).map(([name, one]) => [name, one.value]),
            ),
            once: key,
            trust: lowestTrust(Object.values(inputs).map((one) => one.trust)),
          })
          .pipe(Effect.mapError(({ message }) => new StepFailure({ message, state: "failed" })))
        return { _tag: "done", outputs: {} }
      })

    // ——— Questions of the workflow ———

    const askBody = (
      step: AskStep,
      frame: Frame,
      key: string,
      mine: RunStepHead | undefined,
    ): Effect.Effect<Outcome, StepFailure> =>
      Effect.gen(function* () {
        const question = yield* resolveGiven(frame, step.question, step)
        const show = step.show === undefined ? null : yield* resolveGiven(frame, step.show, step)
        const print = printOf(step, catalog, {
          question: question.value,
          show: show?.value ?? null,
        })
        if (mine === undefined) {
          const kept = yield* keepOrRun(key, step, frame, print, {})
          if (kept !== null) return kept
        }
        yield* begin(key, step, frame, mine, {}, print)
        const answer: AskAnswer | null = yield* ask(key, {
          title: literal(textOf(question.value)),
          show: show === null ? null : { value: textOf(show.value), trust: show.trust },
          fields: step.fields ?? [],
          // A question with no answer of its own is one I read, then go on.
          choices:
            step.choices === undefined || step.choices.length === 0
              ? [choice("go", text("ask.goOn"))]
              : step.choices.map((one) => choice(one.name, literal(one.label || one.name))),
        })
        if (answer === null) return { _tag: "skipped" }
        const given: Record<string, Trusted> = { choice: { value: answer.choice, trust: "own" } }
        for (const [name, value] of Object.entries(answer.values)) {
          given[name] = { value, trust: "own" }
        }
        return { _tag: "done", outputs: given }
      })

    // ——— Waits ———

    /** What a wait gives: `met`, and the target's fields as it read them last. */
    const waitOutputs = (
      met: boolean,
      fields: Readonly<Record<string, Trusted>> | null,
    ): Readonly<Record<string, Trusted>> => ({ ...fields, met: { value: met, trust: "own" } })

    /** A wait on a time (`for`), or until a condition on the target holds (`until`, `upTo`). */
    const waitBody = (
      step: WaitStep,
      frame: Frame,
      key: string,
      mine: RunStepHead | undefined,
    ): Effect.Effect<Outcome, StepFailure> =>
      Effect.gen(function* () {
        // Its target counts: a wait kept for another target would say what this one never did.
        const print = printOf(step, catalog, valuesOf({}, target === null ? [] : [target.ref]))
        if (mine === undefined) {
          const kept = yield* keepOrRun(key, step, frame, print, {})
          if (kept !== null) return kept
        }
        const begun = yield* begin(key, step, frame, mine, {}, print)
        // Its first time is kept: replayed after a restart, it waits for the same end.
        const head: RunStepHead = { ...begun, state: "waiting" }
        yield* put(head)
        if (step.for !== undefined) {
          const at = head.startedAt + (spanMs(step.for) ?? 0)
          yield* whileWaiting(
            key,
            head.title,
            scope.sleepUntil({ id: key, at, reason: text("wait.time", { at }) }),
          )
          const read = target === null ? null : yield* Effect.option(readAgain(target.ref))
          const fields = read === null || Option.isNone(read) ? null : read.value.fields
          return { _tag: "done", outputs: waitOutputs(true, fields) }
        }
        if (step.until === undefined || step.upTo === undefined) {
          return yield* new StepFailure({ message: text("issue.waitNoLimit"), state: "failed" })
        }
        if (target === null) {
          return yield* new StepFailure({ message: text("issue.waitNoTarget"), state: "failed" })
        }
        const ref = target.ref
        const until = step.until
        const deadline = head.startedAt + (spanMs(step.upTo) ?? 0)
        const known = knownAt(document, step.id, catalog).filter((one) =>
          one.ref.startsWith("target."),
        )
        const grammar = waitGrammarOf(known)
        // What `fresh.field` was when `since` began, in the same block: the same value is old.
        const fresh = step.fresh
        const seen =
          fresh === undefined ? null : (heads.get(frame.prefix + fresh.since)?.seen ?? null)
        const old =
          fresh !== undefined && seen !== null && fresh.field in seen
            ? JSON.stringify(seen[fresh.field] ?? null)
            : null
        const failed = (message: Text) => new StepFailure({ message, state: "failed" })
        return yield* whileWaiting(
          key,
          head.title,
          Effect.gen(function* () {
            while (true) {
              const readAt = yield* now
              const read = yield* readAgain(ref).pipe(
                Effect.mapError((refused) => failed(refused.message)),
              )
              if (!read.followed)
                return yield* failed(text("step.notFollowed", { target: ref.label }))
              const fields = read.fields ?? {}
              const subject = subjectOf(known, (one) => {
                const [field, ...rest] = one.path
                const found = field === undefined ? undefined : fields[field]
                return found === undefined
                  ? null
                  : { value: valueAt(found.value, rest), trust: found.trust }
              })
              const met = yield* holds(grammar, until, subject)
              const isNew =
                old === null || fresh === undefined
                  ? true
                  : JSON.stringify(fields[fresh.field]?.value ?? null) !== old
              if (met && isNew) return { _tag: "done", outputs: waitOutputs(true, fields) } as const
              // `upTo` passed, maybe while the laptop slept: it read once more, and gives up.
              if (readAt >= deadline) {
                return { _tag: "done", outputs: waitOutputs(false, fields) } as const
              }
              const after = yield* now
              yield* Effect.raceFirst(
                nextEvent(ref, after),
                napUntil(Math.min(readAt + WAIT_EVERY_MS, deadline)),
              )
            }
          }),
        )
      })

    // ——— Repeat ———

    /**
     * Turn `n` runs the block's steps under `<key>[n].`, `turn` being `n`; after each turn, `until`
     * is read. True: done. Past `upTo` turns, the step fails.
     */
    const repeatBody = (step: RepeatStep, frame: Frame, key: string) =>
      Effect.gen(function* () {
        const known = knownInside(document, step, catalog)
        const grammar = grammarOf(known)
        for (let n = 1; n <= step.upTo; n++) {
          const turn: Frame = {
            prefix: `${key}[${n}].`,
            parent: key,
            item: frame.item,
            turn: n,
            readers: new Map(frame.readers),
            keeping: frame.keeping,
          }
          yield* runSteps(step.steps, turn)
          frame.keeping = turn.keeping
          // Read from outside, a step of the `repeat` is that of its last turn.
          for (const { step: inner } of allSteps(step.steps)) {
            const reader = turn.readers.get(inner.id)
            if (reader !== undefined) frame.readers.set(inner.id, reader)
          }
          const subject = subjectOf(known, (ref) => readRef(turn, ref))
          if (yield* holds(grammar, step.until, subject)) return
        }
        return yield* new StepFailure({
          message: text("step.notGreen", { turns: step.upTo }),
          state: "failed",
        })
      })

    /** A write that may have left before Daive stopped: never sent again without my word. */
    const sentOrAgain = (step: Step, key: string) =>
      Effect.map(
        ask(
          `${key}:sent`,
          formOf(text("ask.maySent", { step: step.label ?? step.id }), [
            choice("sent", text("ask.wasSent")),
            choice("again", text("ask.sendAgain")),
          ]),
        ),
        (answer) => answer?.choice === "again",
      )

    // ——— Steps ———

    const leaf = (step: Step, frame: Frame, key: string, mine: RunStepHead | undefined) => {
      switch (step.kind) {
        case "action":
          return actionBody(step, frame, key, mine)
        case "function":
          return functionBody(step, frame, key, mine)
        case "code":
          return codeBody(step, frame, key, mine)
        case "event":
          return eventBody(step, frame, key, mine)
        case "ask":
          return askBody(step, frame, key, mine)
        case "wait":
          return waitBody(step, frame, key, mine)
        default:
          return Effect.die(new Error(`${step.kind} is a block, not a leaf`))
      }
    }

    /** A leaf, then, once it went on in a session and ended well, its outputs told as the last. */
    const performLeaf = (step: Step, frame: Frame, key: string) =>
      Effect.tap(performedLeaf(step, frame, key), () =>
        Effect.sync(() => {
          if (step.kind !== "action" || step.session === undefined) return
          const opener = frame.readers.get(step.session)?.key ?? null
          if (opener !== null && heads.get(key)?.state === "done") goneOn(opener, key)
        }),
      )

    const performedLeaf = (step: Step, frame: Frame, key: string) =>
      Effect.gen(function* () {
        const mine = heads.get(key)
        frame.readers.set(step.id, readerOf(key, touched))
        if (mine !== undefined && isStepEnded(mine.state)) {
          // Replayed: a step this run did itself means the ones after it run.
          if (mine.keptFrom === null) frame.keeping = false
          yield* loadOutputs(key)
          return yield* afterEnd(step, mine)
        }
        // Begun in this run, or one that is never kept: what follows runs.
        if (mine !== undefined || !keepable(step)) frame.keeping = false
        if (mine?.state === "sending" && !(yield* sentOrAgain(step, key))) {
          outputs.set(key, {})
          yield* end(key, { state: "done", detail: text("step.sentKept") })
          return
        }
        if (step.kind === "code" && mine?.took === RAN && !(yield* codeAgain(step, key))) {
          outputs.set(key, {})
          yield* end(key, { state: "skipped" })
          return
        }
        const exit = yield* Effect.exit(leaf(step, frame, key, mine))
        if (Exit.isSuccess(exit)) {
          const outcome = exit.value
          if (outcome._tag === "kept") {
            // Its values first: a replay that finds its head done reads them back.
            outputs.set(key, outcome.outputs)
            yield* scope.steps.values(key, "inputs", outcome.inputs).pipe(Effect.ignore)
            yield* scope.steps.values(key, "outputs", outcome.outputs).pipe(Effect.ignore)
            yield* put(outcome.head)
            return
          }
          if (outcome._tag === "skipped") {
            outputs.set(key, {})
            yield* end(key, { state: "skipped" })
            return
          }
          outputs.set(key, outcome.outputs)
          yield* scope.steps
            .values(key, "outputs", outcome.outputs)
            .pipe(Effect.catch(() => Effect.void))
          yield* end(key, { state: "done", ...outcome.patch })
          // Added once its head says done: a replay never adds it twice.
          if (outcome.usage !== undefined && outcome.usage !== null) {
            yield* scope.addUsage(outcome.usage)
          }
          return
        }
        const error = Option.getOrNull(Exit.findErrorOption(exit))
        if (error === null || error._tag !== "StepFailure") return yield* exit
        outputs.set(key, {})
        const at = yield* now
        yield* put({
          ...(heads.get(key) ?? blankHead(key, step, frame, at)),
          state: error.state,
          error: error.message,
          endedAt: at,
        })
        return yield* afterEnd(step, heads.get(key) as RunStepHead)
      })

    /** The value of a condition's fields among `known`, by their name in the condition. */
    const subjectOf = conditionSubject

    /** The value of a condition's fields at `step`, by their name in the condition. */
    const subjectAt = (frame: Frame, step: Step): FilterSubject =>
      subjectOf(knownAt(document, step.id, catalog), (ref) => readRef(frame, ref))

    /** Whether `condition` holds on `subject`; a condition that cannot be read fails the step. */
    const holds = (grammar: FilterGrammar, condition: string, subject: FilterSubject) =>
      Effect.gen(function* () {
        const parsed = parseFilter(grammar, condition)
        if (parsed._tag === "Error") {
          return yield* new StepFailure({
            message: text("step.conditionWrong", { reason: parsed.error.message }),
            state: "failed",
          })
        }
        return filterMatches(grammar, parsed.filter, subject, null)
      })

    const ifBody = (step: IfStep, frame: Frame, key: string, mine: RunStepHead | undefined) =>
      Effect.gen(function* () {
        let took = mine?.took ?? null
        if (took === null) {
          const grammar = grammarOf(knownAt(document, step.id, catalog))
          const subject = subjectAt(frame, step)
          took = "otherwise"
          for (const [index, one] of step.cases.entries()) {
            const parsed = parseFilter(grammar, one.when)
            if (parsed._tag === "Error") {
              return yield* new StepFailure({
                message: text("step.conditionWrong", { reason: parsed.error.message }),
                state: "failed",
              })
            }
            if (filterMatches(grammar, parsed.filter, subject, null)) {
              took = String(index)
              break
            }
          }
          yield* put({ ...(heads.get(key) as RunStepHead), took })
        }
        const steps =
          took === "otherwise" ? (step.otherwise ?? []) : (step.cases[Number(took)]?.steps ?? [])
        const inner: Frame = { ...frame, parent: key }
        yield* runSteps(steps, inner)
        frame.keeping = inner.keeping
      })

    const parallelBody = (step: ParallelStep, frame: Frame, key: string) =>
      Effect.gen(function* () {
        // Each branch runs to its end, keeping on its own; the block fails after, with the first
        // that failed.
        const branches: ReadonlyArray<Frame> = step.branches.map(() => ({ ...frame, parent: key }))
        const ended = yield* Effect.forEach(
          step.branches,
          (branch, index) => Effect.result(runSteps(branch.steps, branches[index] as Frame)),
          { concurrency: "unbounded" },
        )
        frame.keeping = branches.every((one) => one.keeping)
        for (const one of ended) if (Result.isFailure(one)) return yield* Effect.fail(one.failure)
      })

    const eachBody = (step: EachStep, frame: Frame, key: string, mine: RunStepHead | undefined) =>
      Effect.gen(function* () {
        // The list is frozen as it began: a replay reads the same items.
        const written = mine === undefined ? undefined : (yield* scope.steps.read(key)).inputs
        let list = written?.items ?? null
        if (list === null) {
          const found = yield* resolveGiven(frame, step.of, step)
          if (!Array.isArray(found.value)) {
            return yield* new StepFailure({
              message: text("issue.notAList", { ref: step.of }),
              state: "failed",
            })
          }
          if (found.value.length > LIMITS.items) {
            return yield* new StepFailure({
              message: text("step.tooManyItems", { max: LIMITS.items, count: found.value.length }),
              state: "failed",
            })
          }
          list = found
          yield* scope.steps
            .values(key, "inputs", { items: found })
            .pipe(
              Effect.mapError(
                (tooLarge) => new StepFailure({ message: tooLarge.message, state: "failed" }),
              ),
            )
        }
        const all = Array.isArray(list.value) ? list.value : []
        const items = reuseItems === null ? all : all.slice(0, Math.max(0, reuseItems))
        const trust: Trust = list.trust
        // The head says how many items there are: the canvas counts them before they start.
        const held = heads.get(key)
        if (held !== undefined) {
          yield* put({ ...held, detail: text("run.items", { count: items.length }) })
        }
        const frames: ReadonlyArray<Frame> = items.map((value, index) => ({
          prefix: `${key}[${index}].`,
          parent: key,
          item: { value, trust },
          turn: frame.turn,
          readers: new Map(frame.readers),
          keeping: frame.keeping,
        }))
        const ended = yield* Effect.forEach(
          frames,
          (one) => Effect.result(runSteps(step.steps, one)),
          { concurrency: step.atOnce ?? DEFAULT_AT_ONCE },
        )
        // Kept whole only when every item was tried, and kept.
        frame.keeping = items.length === all.length && frames.every((one) => one.keeping)
        // Read from outside, a step of the `each` is the list of its results.
        for (const { step: inner } of allSteps(step.steps)) {
          const all = (output: string) =>
            gathered(frames.map((one) => one.readers.get(inner.id)?.(output) ?? null))
          frame.readers.set(inner.id, Object.assign(all, { key: null }))
        }
        for (const one of ended) if (Result.isFailure(one)) return yield* Effect.fail(one.failure)
      })

    const performBlock = (step: BlockStep, frame: Frame, key: string) =>
      Effect.gen(function* () {
        const mine = heads.get(key)
        frame.readers.set(step.id, readerOf(key, touched))
        const over = mine !== undefined && isStepEnded(mine.state)
        if (!over) yield* begin(key, step, frame, mine, {}, printOf(step, catalog, null))
        const body =
          step.kind === "if"
            ? ifBody(step, frame, key, mine)
            : step.kind === "parallel"
              ? parallelBody(step, frame, key)
              : step.kind === "each"
                ? eachBody(step, frame, key, mine)
                : repeatBody(step, frame, key)
        const exit = yield* Effect.exit(body)
        if (Exit.isSuccess(exit)) {
          // Its whole content kept: so is the block, from the run that did it.
          const keptFrom = frame.keeping ? (reuse?.run ?? adoptedRunOf(reuse)) : null
          if (!over) yield* end(key, { state: "done", keptFrom })
          return
        }
        const error = Option.getOrNull(Exit.findErrorOption(exit))
        if (error === null || error._tag === "BudgetStop") return yield* exit
        if (error._tag === "EndHere") {
          if (!over) yield* end(key, { state: "done" })
          return yield* exit
        }
        if (!over) yield* end(key, { state: "failed", error: error.message })
        return yield* afterEnd(step, heads.get(key) as RunStepHead)
      })

    const perform = (
      step: Step,
      frame: Frame,
    ): Effect.Effect<void, StepStop | BudgetStop | EndHere> => {
      const key = frame.prefix + step.id
      const performed = (
        isBlock(step) ? performBlock(step, frame, key) : performLeaf(step, frame, key)
      ) as Effect.Effect<void, StepStop | BudgetStop | EndHere>
      // `Reuse.until`: the last step to run; the try ends once it is over.
      return reuse?.until === key
        ? Effect.andThen(performed, Effect.fail(new EndHere()))
        : performed
    }

    const runSteps = (steps: ReadonlyArray<Step>, frame: Frame) =>
      Effect.forEach(steps, (one) => perform(one, frame), { discard: true })

    // ——— A restart cut children ———

    /** The children a restart cut: one question for them all. */
    const askCut = Effect.gen(function* () {
      const cut: Array<{ key: string; run: Run }> = []
      for (const head of heads.values()) {
        if ((head.state !== "working" && head.state !== "needsMe") || head.run === null) continue
        const run = yield* childNow(head.run)
        if (run?.status === "interrupted") cut.push({ key: head.key, run })
      }
      if (cut.length === 0) return
      const answer = yield* ask(
        "$cut",
        formOf(text("ask.cut", { count: cut.length }), [
          choice("resume", text("ask.resumeThem")),
          choice("leave", text("ask.leaveThem")),
        ]),
      )
      for (const one of cut) {
        if (answer?.choice === "resume") {
          yield* Effect.ignore(scope.children.resume(one.run.id))
        } else {
          yield* end(one.key, { state: "stopped", error: text("ask.leaveThem") })
        }
      }
    })

    // ——— The run ———

    const top: Frame = {
      prefix: "",
      parent: null,
      item: null,
      turn: null,
      readers: new Map(),
      keeping: reuse !== null,
    }
    // Reattached: the wait its leaves left when Daive stopped is told again by those that still
    // wait as they are replayed; until then, it would say that steps wait that no longer do.
    const leftWaiting = scope.run.waits.some((one) => one._tag === "Kind" && one.id === STEPS_WAIT)
    const done = yield* Effect.exit(
      Effect.gen(function* () {
        if (leftWaiting) yield* scope.unwait(STEPS_WAIT)
        yield* askCut
        yield* runSteps(document.steps, top)
      }),
    )
    const error = Exit.isFailure(done) ? Option.getOrNull(Exit.findErrorOption(done)) : null
    if (Exit.isFailure(done) && error?._tag !== "EndHere") {
      if (error === null) return yield* Effect.die(done.cause)
      return yield* new RunFailed({
        message: error._tag === "BudgetStop" ? text("end.budget") : error.message,
      })
    }
    for (const spec of outputsOf(document, catalog)) {
      const given = document.outputs?.[spec.name]
      if (given === undefined) continue
      const found = resolve(given, (ref) => readRef(top, ref))
      if (found.value === null) continue
      const wrong = checkValue(spec.type, found.value)
      if (wrong !== null) {
        const name = issuePlace(spec.name, wrong)
        return yield* new RunFailed({
          message: text("end.outputWrong", { name, reason: issueText(wrong) }),
        })
      }
      yield* scope.output(spec.name, found.value)
    }
  })
