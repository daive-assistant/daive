import {
  type AskAnswer,
  type AskForm,
  type CatalogSnapshot,
  checkValue,
  effectiveBindings,
  type FilterSubject,
  filterMatches,
  fingerprint,
  isEnded,
  isListType,
  isStepEnded,
  isTextKey,
  type LabelledRef,
  launchableIn,
  literal,
  parseFilter,
  parseSubjectKey,
  type Run,
  type RunStepHead,
  type SubjectValue,
  type TargetRef,
  type Text,
  type Trust,
  type TrustedValue,
  textOf,
  type Usage,
  type Value,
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
  DEFAULT_AT_ONCE,
  DEFAULT_BUDGET,
  type EachStep,
  type FunctionStep,
  type Given,
  type IfStep,
  isBlock,
  LIMITS,
  type ParallelStep,
  type Step,
  type WorkflowDocument,
} from "../../shared/document.ts"
import {
  childTrust,
  conditionName,
  gathered,
  grammarOf,
  knownAt,
  type Ref,
  refOf,
  resolve,
  type Trusted,
  valueAt,
} from "../../shared/refs.ts"
import { outputsOf } from "../domain/defs.ts"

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

/** What a step reads of another: one of its outputs, `ok` or `error`; `null`: nothing. */
type Reader = (output: string) => Trusted | null

/** Where steps run: their keys' prefix, their block, the item and the turn they see. */
interface Frame {
  readonly prefix: string
  readonly parent: string | null
  readonly item: Trusted | null
  readonly turn: number | null
  /** What a step may read of the steps before it, by id. */
  readonly readers: Map<string, Reader>
}

/** The workflow's target as the run began: its reference and its fields with their trust. */
export interface WorkflowTarget {
  readonly ref: LabelledRef
  readonly fields: Readonly<Record<string, Trusted>>
}

export interface EngineInput {
  readonly scope: RunScope
  readonly document: WorkflowDocument
  /** The catalog of now: the actions' outputs and effects, the functions' effects. */
  readonly catalog: CatalogSnapshot
  readonly target: WorkflowTarget | null
}

/** How a leaf ended: done with its outputs, or skipped. */
type Outcome =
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
const subjectValueOf = (value: Value): SubjectValue => {
  if (value === null || typeof value !== "object") return value
  if (Array.isArray(value)) return value.map((one) => textOf(one))
  return textOf(value)
}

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
    const { scope, document, catalog, target } = input
    const heads = new Map(yield* scope.steps.all)
    const outputs = new Map<string, Readonly<Record<string, TrustedValue>>>()
    /** Writes a dry run held back: what reads them stops the try. */
    const heldBack = new Set<string>()
    /** The live cost of the children still working, by step. */
    const live = new Map<string, number>()
    /** The leaves that wait now, by key, with their title. */
    const waiting = new Map<string, string>()
    const budgetLock = yield* Semaphore.make(1)
    const reuseItems = scope.run.request.reuse?.items ?? null

    const put = (head: RunStepHead) =>
      Effect.suspend(() => {
        heads.set(head.key, head)
        return scope.steps.put(head)
      })

    const now = Clock.currentTimeMillis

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

    /** `effect`, while the leaf `key` waits: the run is `waiting` as long as one leaf is. */
    const whileWaiting = <A, E, R>(key: string, title: Text, effect: Effect.Effect<A, E, R>) =>
      Effect.acquireUseRelease(
        Effect.suspend(() => {
          waiting.set(key, textValue(title))
          return told(waiting.size, waiting.values().next().value)
        }),
        () => effect,
        () =>
          Effect.suspend(() => {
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

    /** What the step `key` gives a reader: `ok`, `error`, or one of its outputs. */
    const readerOf =
      (key: string, touched: Set<string>): Reader =>
      (output) => {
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
        return outputs.get(key)?.[output] ?? null
      }

    /** The keys a reading touched that a dry run held back. */
    const touched = new Set<string>()

    const readRef = (frame: Frame, ref: Ref): Trusted | null => {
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

    /** Every input of an action or a function, resolved; an empty one fills nothing. */
    const inputsOf = (frame: Frame, step: ActionStep | FunctionStep) =>
      Effect.gen(function* () {
        const given: Record<string, Trusted> = {}
        for (const [name, one] of Object.entries(step.inputs ?? {})) {
          const found = yield* resolveGiven(frame, one, step)
          if (found.value !== null) given[name] = found
        }
        return given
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
          seen: null,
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

    /** The target a step names, or the workflow's. */
    const targetOf = (frame: Frame, step: ActionStep | FunctionStep, key: string) =>
      Effect.gen(function* () {
        if (step.target === undefined) return { ref: null as TargetRef | null, act: true }
        const found = yield* resolveGiven(frame, step.target, step)
        if (!isTargetValue(found.value)) {
          return yield* new StepFailure({
            message: text("step.noTarget", { ref: step.target }),
            state: "failed",
          })
        }
        const ref: TargetRef = { kind: found.value.kind, id: found.value.id }
        return { ref, act: yield* mayActOn(key, found) }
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
        const inputs = yield* inputsOf(frame, step)
        const named = yield* targetOf(frame, step, key)
        const head = yield* begin(
          key,
          step,
          frame,
          mine,
          inputs,
          fingerprint([step.action, action.digest, JSON.stringify(inputs)]),
        )
        if (!named.act) return { _tag: "skipped" }
        const takesTarget =
          target !== null &&
          effectiveBindings(action.bindings).some(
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
        const launch = (name: string) =>
          Effect.gen(function* () {
            yield* checkBudget
            const child = yield* scope.children
              .launch({ subject, targets, inputs, place: "parent", step: name, once: true })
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
        const named = yield* targetOf(frame, step, key)
        const head = yield* begin(
          key,
          step,
          frame,
          mine,
          inputs,
          fingerprint([step.function, JSON.stringify(inputs)]),
        )
        if (!named.act) return { _tag: "skipped" }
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
        // A write: the core's card every time, never approved beforehand; `sending` is on the disk
        // before it leaves, so that a restart never sends it again in silence.
        const called = yield* scope
          .call({
            ...request,
            leaving: put({ ...(heads.get(key) ?? head), state: "sending" }),
          })
          .pipe(Effect.mapError((error) => failed(error.message)))
        if (!called.sent) heldBack.add(key)
        return { _tag: "done", outputs: called.outputs }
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
        yield* begin(key, step, frame, mine, {}, fingerprint([step.question, step.show ?? ""]))
        const answer: AskAnswer | null = yield* ask(key, {
          title: literal(textOf(question.value)),
          show: show === null ? null : { value: textOf(show.value), trust: show.trust },
          fields: step.fields ?? [],
          choices: (step.choices ?? []).map((one) => choice(one.name, literal(one.label))),
        })
        if (answer === null) return { _tag: "skipped" }
        const given: Record<string, Trusted> = { choice: { value: answer.choice, trust: "own" } }
        for (const [name, value] of Object.entries(answer.values)) {
          given[name] = { value, trust: "own" }
        }
        return { _tag: "done", outputs: given }
      })

    /** A step whose kind does not run yet. */
    const notYet = (step: Step, frame: Frame, key: string, mine: RunStepHead | undefined) =>
      Effect.gen(function* () {
        yield* begin(key, step, frame, mine, {}, "")
        return yield* new StepFailure({ message: text("step.notYet"), state: "failed" })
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
        case "ask":
          return askBody(step, frame, key, mine)
        default:
          return notYet(step, frame, key, mine)
      }
    }

    const performLeaf = (step: Step, frame: Frame, key: string) =>
      Effect.gen(function* () {
        const mine = heads.get(key)
        frame.readers.set(step.id, readerOf(key, touched))
        if (mine !== undefined && isStepEnded(mine.state)) {
          yield* loadOutputs(key)
          return yield* afterEnd(step, mine)
        }
        if (mine?.state === "sending" && !(yield* sentOrAgain(step, key))) {
          outputs.set(key, {})
          yield* end(key, { state: "done", detail: text("step.sentKept") })
          return
        }
        const exit = yield* Effect.exit(leaf(step, frame, key, mine))
        if (Exit.isSuccess(exit)) {
          const outcome = exit.value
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

    /** The value of a condition's fields at `step`, by their name in the condition. */
    const subjectAt = (frame: Frame, step: Step): FilterSubject => {
      const subject: Record<string, SubjectValue> = {}
      for (const known of knownAt(document, step.id, catalog)) {
        const value = readRef(frame, refOf(known.ref))?.value ?? null
        const name = conditionName(known.ref)
        if (isListType(known.type)) {
          subject[`${name}.count`] = Array.isArray(value) ? value.length : null
        } else {
          subject[name] = subjectValueOf(value)
        }
      }
      return subject
    }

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
        yield* runSteps(steps, { ...frame, parent: key })
      })

    const parallelBody = (step: ParallelStep, frame: Frame, key: string) =>
      Effect.gen(function* () {
        // Each branch runs to its end; the block fails after, with the first that failed.
        const ended = yield* Effect.forEach(
          step.branches,
          (branch) => Effect.result(runSteps(branch.steps, { ...frame, parent: key })),
          { concurrency: "unbounded" },
        )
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
        const frames: ReadonlyArray<Frame> = items.map((value, index) => ({
          prefix: `${key}[${index}].`,
          parent: key,
          item: { value, trust },
          turn: frame.turn,
          readers: new Map(frame.readers),
        }))
        const ended = yield* Effect.forEach(
          frames,
          (one) => Effect.result(runSteps(step.steps, one)),
          { concurrency: step.atOnce ?? DEFAULT_AT_ONCE },
        )
        // Read from outside, a step of the `each` is the list of its results.
        for (const { step: inner } of allSteps(step.steps)) {
          frame.readers.set(inner.id, (output) =>
            gathered(frames.map((one) => one.readers.get(inner.id)?.(output) ?? null)),
          )
        }
        for (const one of ended) if (Result.isFailure(one)) return yield* Effect.fail(one.failure)
      })

    const performBlock = (step: BlockStep, frame: Frame, key: string) =>
      Effect.gen(function* () {
        const mine = heads.get(key)
        frame.readers.set(step.id, readerOf(key, touched))
        const over = mine !== undefined && isStepEnded(mine.state)
        if (!over) yield* begin(key, step, frame, mine, {}, fingerprint([step.kind, step.id]))
        const body =
          step.kind === "if"
            ? ifBody(step, frame, key, mine)
            : step.kind === "parallel"
              ? parallelBody(step, frame, key)
              : step.kind === "each"
                ? eachBody(step, frame, key, mine)
                : Effect.fail(new StepFailure({ message: text("step.notYet"), state: "failed" }))
        const exit = yield* Effect.exit(body)
        if (Exit.isSuccess(exit)) {
          if (!over) yield* end(key, { state: "done" })
          return
        }
        const error = Option.getOrNull(Exit.findErrorOption(exit))
        if (error === null || error._tag === "BudgetStop") return yield* exit
        if (!over) yield* end(key, { state: "failed", error: error.message })
        return yield* afterEnd(step, heads.get(key) as RunStepHead)
      })

    const perform = (step: Step, frame: Frame): Effect.Effect<void, StepStop | BudgetStop> => {
      const key = frame.prefix + step.id
      return (
        isBlock(step) ? performBlock(step, frame, key) : performLeaf(step, frame, key)
      ) as Effect.Effect<void, StepStop | BudgetStop>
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

    const top: Frame = { prefix: "", parent: null, item: null, turn: null, readers: new Map() }
    const done = yield* Effect.exit(
      Effect.gen(function* () {
        yield* askCut
        yield* runSteps(document.steps, top)
      }),
    )
    if (Exit.isFailure(done)) {
      const error = Option.getOrNull(Exit.findErrorOption(done))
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
      if (checkValue(spec.type, found.value) !== null) {
        return yield* new RunFailed({ message: text("end.outputWrong", { name: spec.name }) })
      }
      yield* scope.output(spec.name, found.value)
    }
  })
