import {
  checkValue,
  type FieldType,
  FileValue,
  fenceUntrusted,
  type InputSpec,
  isLabelledRef,
  isListType,
  isRecordType,
  isRequired,
  isRequiredField,
  type LabelledRef,
  lowered,
  type OperationPreview,
  type RecordType,
  type ScalarType,
  type TargetRef,
  type TargetSummary,
  TargetsMessages,
  type Text,
  type Trust,
  textOf,
  Value,
} from "@daive/sdk/contracts"
import {
  OperationFailed,
  type OperationSpec,
  type SessionCall,
  type SessionTool,
  type ToolCall,
} from "@daive/sdk/server"
import { Context, Effect, Layer, Option, Schema, type Scope, SubscriptionRef } from "effect"
import { refusedForSession, ToolRegistry } from "../../sessions/index.ts"
import { OPERATION_TEXTS } from "../domain/operationTexts.ts"

/** How long an operation or a function may take. */
export const OPERATION_TIMEOUT = "30 seconds"

/**
 * An operation, or a function, as the core holds it: its `id` and its `kind` are whole names
 * (`<plugin>.<name>`), the catalog having prefixed the local names its plugin registered it with.
 */
// biome-ignore lint/suspicious/noExplicitAny: operations on entities of any kind
export type AnyOperation = OperationSpec<any>

/** What the runs context tells the operations of a run: its targets by role. */
export interface RunFacts {
  readonly targets: Readonly<Record<string, ReadonlyArray<LabelledRef>>>
}

/** The runs context's side of the operations' tools (it depends on the catalog, not the reverse). */
export interface RunsHook {
  /** The run `run` as the operations see it, `null` when there is none. */
  readonly factsOf: (run: string) => Effect.Effect<RunFacts | null>
  /** Links the targets a write created to the run `run` (`produced`). */
  readonly produced: (run: string, targets: ReadonlyArray<LabelledRef>) => Effect.Effect<void>
}

const NO_RUNS: RunsHook = {
  factsOf: () => Effect.succeed(null),
  produced: () => Effect.void,
}

/** What a call needs of the catalog. */
export interface OperationDeps {
  readonly parse: (text: string) => Effect.Effect<ReadonlyArray<TargetSummary>>
  readonly resolve: (ref: TargetRef) => Effect.Effect<
    | {
        readonly _tag: "Found"
        readonly entity: unknown
        readonly label: string
        /** Its text was written outside: what the operation returns is too. */
        readonly outside?: boolean
      }
    | { readonly _tag: "Gone" }
  >
}

/** Where a call finds its target. */
export type TargetChoice =
  /** A reference or a URL (the tool's `target` parameter). */
  | { readonly _tag: "Named"; readonly text: string }
  /** A ref (`RunScope.call`). */
  | { readonly _tag: "Ref"; readonly ref: TargetRef }
  /** None named: the one target of the operation's kind among `targets` (a run's), if any. */
  | {
      readonly _tag: "OfRun"
      readonly targets: Readonly<Record<string, ReadonlyArray<LabelledRef>>> | null
    }

/**
 * A call ready to run: its operation, or its function, its target (`null` when it takes none) and
 * its checked inputs.
 */
export interface PreparedCall {
  readonly operation: AnyOperation
  readonly entity: unknown
  readonly target: LabelledRef | null
  readonly input: Readonly<Record<string, Value>>
  /** Its target's text was written outside, so what it returns is outside text too. */
  readonly outside: boolean
}

const scalarSchema = (type: ScalarType): Schema.Top => {
  if (typeof type === "object") {
    return "choice" in type ? Schema.Literals(type.choice) : Schema.String
  }
  switch (type) {
    case "number":
      return Schema.Number
    case "boolean":
      return Schema.Boolean
    case "file":
      return FileValue
    default:
      return Schema.String
  }
}

/** A record: its fields, the ones it does not require optional. */
const recordSchema = (type: RecordType): Schema.Top =>
  Schema.Struct(
    Object.fromEntries(
      Object.entries(type.record).map(([name, field]) => {
        const schema = fieldSchema(field)
        return [name, isRequiredField(type, name) ? schema : Schema.optionalKey(schema)]
      }),
    ),
  )

const fieldSchema = (type: FieldType): Schema.Top => {
  if (isRecordType(type)) return recordSchema(type)
  if (!isListType(type)) return scalarSchema(type)
  const item = type.list
  return Schema.Array(isRecordType(item) ? recordSchema(item) : scalarSchema(item))
}

/**
 * What a model reads of the input `spec`: its `help`, else its `label`, the words of its choices,
 * its default.
 */
const describedInput = (spec: InputSpec, englishOf: (text: Text) => string): string => {
  const choices = Object.entries(spec.choiceLabels ?? {})
    .map(([value, label]) => `${value}: ${englishOf(label)}`)
    .join("; ")
  const scalar = isListType(spec.type) ? spec.type.list : spec.type
  return [
    englishOf(spec.help ?? spec.label),
    ...(typeof scalar === "object" && "target" in scalar ? ["A reference or a URL."] : []),
    ...(choices === "" ? [] : [`Choices: ${choices}.`]),
    ...((spec.default ?? null) === null ? [] : [`Default: ${JSON.stringify(spec.default)}.`]),
  ]
    .filter((sentence) => sentence.trim() !== "")
    .join(" ")
}

/**
 * The parameters of a tool the person made (`MadeTool.inputs`): each input as plain JSON, with what
 * it is; one with a default may be left out.
 */
export const parametersOfInputs = (
  inputs: ReadonlyArray<InputSpec>,
  englishOf: (text: Text) => string,
): Schema.Struct<Schema.Struct.Fields> =>
  Schema.Struct(
    Object.fromEntries(
      inputs.map((spec) => {
        const schema = fieldSchema(spec.type).annotate({
          description: describedInput(spec, englishOf),
        })
        const given = isRequired(spec) && (spec.default ?? null) === null
        return [spec.name, given ? schema : Schema.optionalKey(schema)]
      }),
    ),
  )

/**
 * The parameters of the derived tool: `target` (a reference or URL of the operation's kind,
 * optional; none for an operation that takes no target), then the operation's inputs, as plain
 * JSON. A target-typed input is a reference.
 */
export const parametersOf = (
  inputs: ReadonlyArray<InputSpec>,
  takesTarget = true,
): Schema.Struct<Schema.Struct.Fields> => {
  const fields: Record<string, Schema.Top> = {}
  if (takesTarget) {
    fields.target = Schema.optionalKey(
      Schema.String.annotate({ description: OPERATION_TEXTS.targetParameter }),
    )
  }
  for (const spec of inputs) {
    const schema = fieldSchema(spec.type)
    fields[spec.name] = isRequired(spec) ? schema : Schema.optionalKey(schema)
  }
  return Schema.Struct(fields)
}

const isValue = Schema.is(Value)

/** Whether `operation` works on a target. */
export const takesTarget = (operation: AnyOperation): boolean => operation.targetless !== true

/**
 * Whether `operation` writes outside, and so asks at every call: anything but a read. The catalog
 * refuses an effect that is neither at registration; this keeps a slip on the side that asks.
 */
export const isWrite = (operation: AnyOperation): boolean => operation.effect !== "read"

const refused = (message: Text, reason: string) =>
  Effect.fail(new OperationFailed({ message, reason }))

/**
 * The target and the checked inputs of a call, shared by the derived tool and `RunScope.call`:
 * the target named, or the one of the operation's kind among the run's; its entity read again
 * (15 s, by the kind); each input checked against its spec, a missing optional one given its
 * default.
 */
export const prepareCall = (
  operation: AnyOperation,
  deps: OperationDeps,
  choice: TargetChoice,
  args: Readonly<Record<string, unknown>>,
): Effect.Effect<PreparedCall, OperationFailed> =>
  Effect.gen(function* () {
    const kind = operation.kind
    let entity: unknown = null
    let target: LabelledRef | null = null
    let outside = false
    if (!takesTarget(operation)) {
      const named = choice._tag === "Ref" || (choice._tag === "Named" && choice.text.trim() !== "")
      if (named) {
        return yield* refused(TargetsMessages.text("operationNoTarget"), OPERATION_TEXTS.noTarget)
      }
    } else {
      let ref: TargetRef
      if (choice._tag === "Named" && choice.text.trim() !== "") {
        const found = (yield* deps.parse(choice.text)).filter((it) => it.ref.kind === kind)
        const [one] = found
        if (one === undefined || found.length !== 1) {
          return yield* refused(
            TargetsMessages.text("operationTargetUnknown", { kind }),
            OPERATION_TEXTS.unknownTarget(kind),
          )
        }
        ref = one.ref
      } else if (choice._tag === "Ref") {
        if (choice.ref.kind !== kind) {
          return yield* refused(
            TargetsMessages.text("operationTargetUnknown", { kind }),
            OPERATION_TEXTS.unknownTarget(kind),
          )
        }
        ref = { kind, id: choice.ref.id }
      } else {
        const targets = choice._tag === "OfRun" ? choice.targets : null
        const ofKind = Object.values(targets ?? {})
          .flat()
          .filter((it) => it.kind === kind)
        const [only] = ofKind
        if (only === undefined || ofKind.length !== 1) {
          return yield* refused(
            TargetsMessages.text("operationTargetNeeded", { kind }),
            OPERATION_TEXTS.targetNeeded(kind),
          )
        }
        ref = { kind, id: only.id }
      }
      const resolved = yield* deps.resolve(ref)
      if (resolved._tag === "Gone") {
        return yield* refused(
          TargetsMessages.text("operationTargetGone", { id: ref.id }),
          OPERATION_TEXTS.targetGone(ref.id),
        )
      }
      entity = resolved.entity
      target = { kind, id: ref.id, label: resolved.label }
      outside = resolved.outside === true
    }
    const input: Record<string, Value> = {}
    for (const spec of operation.inputs) {
      const raw = args[spec.name]
      const value: Value = isValue(raw) ? raw : null
      if (value === null) {
        if (isRequired(spec) && spec.default === undefined) {
          return yield* refused(
            TargetsMessages.text("operationInputMissing", { name: spec.name }),
            OPERATION_TEXTS.inputMissing(spec.name),
          )
        }
        input[spec.name] = spec.default ?? null
        continue
      }
      if (checkValue(spec.type, value) !== null) {
        return yield* refused(
          TargetsMessages.text("operationInputInvalid", { name: spec.name }),
          OPERATION_TEXTS.inputInvalid(spec.name),
        )
      }
      input[spec.name] = value
    }
    return { operation, entity, target, input, outside }
  })

/**
 * What a yes to `call` does: the operation's own preview, else the core's (its label, its target,
 * each input given as it will leave), for a write that asks and has no `confirm` of its own.
 */
export const previewOf = (call: PreparedCall): Effect.Effect<OperationPreview, OperationFailed> => {
  const { operation } = call
  if (operation.confirm !== undefined) return operation.confirm.preview(call.entity, call.input)
  return Effect.succeed({
    operation: operation.id,
    label: operation.label,
    target: call.target,
    text: null,
    facts: operation.inputs.flatMap((spec) => {
      const value = call.input[spec.name] ?? null
      return value === null ? [] : [{ label: spec.label, value: textOf(value) }]
    }),
  })
}

/** Outputs as the operation declared them: anything else is a bug of the plugin, and dies. */
const checkOutputs = (operation: AnyOperation, outputs: Readonly<Record<string, Value>>) =>
  Effect.gen(function* () {
    for (const [name, value] of Object.entries(outputs)) {
      const spec = operation.outputs.find((it) => it.name === name)
      if (spec === undefined || checkValue(spec.type, value) !== null) {
        return yield* Effect.die(new Error(`${operation.id} gave a wrong output "${name}".`))
      }
    }
    return outputs
  })

/**
 * Runs a prepared call: 30 s at most; its outputs checked, and the `partial` ones of a write that
 * failed part way too (a wrong one dies). A write cut by the time limit may have been done, in
 * part: the model is told to check before it calls again.
 */
export const runCall = (
  call: PreparedCall,
): Effect.Effect<Readonly<Record<string, Value>>, OperationFailed> =>
  Effect.gen(function* () {
    const { operation } = call
    const ran = yield* operation.run(call.entity, call.input).pipe(
      Effect.catchTag("OperationFailed", (failed) =>
        failed.partial === undefined
          ? Effect.fail(failed)
          : Effect.flatMap(checkOutputs(operation, failed.partial), () => Effect.fail(failed)),
      ),
      Effect.timeoutOption(OPERATION_TIMEOUT),
    )
    if (Option.isNone(ran)) {
      return yield* refused(
        TargetsMessages.text("operationTimedOut"),
        isWrite(operation) ? OPERATION_TEXTS.timedOutWrite : OPERATION_TEXTS.timedOut,
      )
    }
    return yield* checkOutputs(operation, ran.value)
  })

/**
 * The trust of the output `name`: its spec's, else the operation's; `outside` when its target's
 * text was written outside.
 */
export const outputTrust = (operation: AnyOperation, name: string, outside = false): Trust =>
  lowered(operation.outputs.find((it) => it.name === name)?.trust ?? operation.trust, outside)

/** The targets a write created, its `{ target }` outputs' values (a read creates none). */
export const producedBy = (
  operation: AnyOperation,
  outputs: Readonly<Record<string, Value>>,
): ReadonlyArray<LabelledRef> => {
  if (!isWrite(operation)) return []
  return operation.outputs.flatMap((spec) => {
    const scalar = isListType(spec.type) ? spec.type.list : spec.type
    if (typeof scalar !== "object" || !("target" in scalar)) return []
    const value = outputs[spec.name] ?? null
    const values = Array.isArray(value) ? value : [value]
    return values.filter((it): it is LabelledRef => it !== null && isLabelledRef(it))
  })
}

/** What the model reads of a result: as it is when `own`, fenced otherwise. */
const forModel = (value: unknown, trust: Trust) =>
  trust === "own" ? value : fenceUntrusted(JSON.stringify(value, null, 2), trust)

/**
 * The session tool the core derives from an operation: it resolves its target, checks its inputs,
 * runs it with a timeout, checks its outputs (a wrong one is a bug of the plugin: it dies), and
 * fences a result that is not `own`. It passes on `writes`, `trust` and `confirm`, which the
 * sessions context enforces. A write always asks the person, at every call: on the operation's own
 * preview, or on the core's (`previewOf`) when it declares none. It refuses a write in a run nobody
 * launched before any preview (`refuse`), and links what a write created to the session's run.
 * Its name is the operation's local name: the registry gives it as `<plugin>_<name>`. A read is
 * given to every session; a write only to a session that names it (its spec's `tools`, which an
 * action's `tools` fill, or `daiveTools`): nobody is offered a write they did not choose.
 */
export const derivedTool = (
  operation: AnyOperation,
  deps: OperationDeps,
  runs: () => Effect.Effect<RunsHook>,
  // biome-ignore lint/suspicious/noExplicitAny: parameters built from the operation's inputs
): SessionTool<any> => {
  const local = operation.id.slice(operation.id.lastIndexOf(".") + 1)
  const writes = isWrite(operation)

  const factsOf = (call: SessionCall) => {
    const run = call.session.run
    return run === null ? Effect.succeed(null) : Effect.flatMap(runs(), (hook) => hook.factsOf(run))
  }

  /** The named target, or the one target of the kind of the run that opened the session. */
  const prepare = (args: Readonly<Record<string, unknown>>, call: SessionCall) =>
    Effect.gen(function* () {
      const named = typeof args.target === "string" ? args.target : ""
      const choice: TargetChoice =
        takesTarget(operation) && named.trim() !== ""
          ? { _tag: "Named", text: named }
          : { _tag: "OfRun", targets: (yield* factsOf(call))?.targets ?? null }
      return yield* prepareCall(operation, deps, choice, args)
    })

  const own = operation.confirm
  return {
    name: local,
    description: operation.description,
    label: operation.label,
    parameters: parametersOf(operation.inputs, takesTarget(operation)),
    everywhere: !writes,
    writes,
    trust: operation.trust,
    ...(writes
      ? {
          // The session's own grant, kept with it: the answer holds once its run is purged.
          refuse: (call: ToolCall) =>
            Effect.succeed(refusedForSession(call.session) ? OPERATION_TEXTS.nobodyBehind : null),
          confirm: {
            preview: (args: Readonly<Record<string, unknown>>, call: SessionCall) =>
              Effect.flatMap(
                prepare(args, call).pipe(
                  Effect.mapError(
                    (error) =>
                      new OperationFailed({
                        message: TargetsMessages.text("operationUnprepared"),
                        reason: error.reason,
                      }),
                  ),
                ),
                previewOf,
              ),
            ...(own?.allow === undefined ? {} : { allow: own.allow }),
            ...(own?.deny === undefined ? {} : { deny: own.deny }),
          },
        }
      : {}),
    handler: (args: Readonly<Record<string, unknown>>, call: SessionCall) =>
      Effect.gen(function* () {
        const run = call.session.run
        const link = (outputs: Readonly<Record<string, Value>>) => {
          const made = producedBy(operation, outputs)
          return run === null || made.length === 0
            ? Effect.void
            : Effect.flatMap(runs(), (hook) => hook.produced(run, made))
        }
        const prepared = yield* prepare(args, call)
        const outputs = yield* runCall(prepared).pipe(
          Effect.tapError((failed) =>
            failed.partial === undefined ? Effect.void : link(failed.partial),
          ),
        )
        yield* link(outputs)
        // On a target written outside, what it returns is outside text, and the session read it.
        const trust = lowered(operation.trust, prepared.outside)
        if (trust === "outside" && operation.trust !== "outside") {
          yield* call.markOutside ?? Effect.void
        }
        // A nested call reads the outputs as data; the session was marked all the same.
        return call.nested === true ? outputs : forModel(outputs, trust)
      }).pipe(
        Effect.mapError((failed) => ({
          message:
            failed.partial === undefined
              ? failed.reason
              : `${failed.reason}\n${OPERATION_TEXTS.partial}\n${String(forModel(failed.partial, operation.trust))}`,
        })),
      ),
  }
}

/**
 * The operations: one session tool derived per registered operation while its plugin is loaded (a
 * read given to every session, a write to those that name it). The runs context tells it what it
 * knows of a run, so that a session a run opened on one target need not name it, and so that a
 * session's write is refused in a run nobody launched and what it made is linked.
 *
 * The functions, which the same engine runs: offered to a run's body alone (`RunScope.call`), by
 * ids of their own, never a tool.
 */
export class Operations extends Context.Service<
  Operations,
  {
    /** Registers the tool of `operation` (whole names) for `owner`, until the scope closes. */
    readonly derive: (
      owner: string,
      operation: AnyOperation,
      deps: OperationDeps,
    ) => Effect.Effect<void, never, Scope.Scope>
    /** The runs context's: how to read a run, and link what a write created to it. */
    readonly useRuns: (hook: RunsHook) => Effect.Effect<void>
    /** The targets of the run `run`, each once, in the order of its inputs; none for an unknown run. */
    readonly runTargets: (run: string) => Effect.Effect<ReadonlyArray<LabelledRef>>
    /** Offers the function `fn` (whole names) to the runs' bodies, until the scope closes. */
    readonly offer: (
      fn: AnyOperation,
      deps: OperationDeps,
    ) => Effect.Effect<void, never, Scope.Scope>
    /** `prepareCall` for the function `id` (whole) offered now; an unknown one fails. */
    readonly prepare: (
      id: string,
      choice: TargetChoice,
      args: Readonly<Record<string, unknown>>,
    ) => Effect.Effect<PreparedCall, OperationFailed>
  }
>()("@daive/core/server/catalog/Operations") {
  static readonly layer = Layer.effect(
    Operations,
    Effect.gen(function* () {
      const tools = yield* ToolRegistry
      const hook = yield* SubscriptionRef.make<RunsHook>(NO_RUNS)
      const functions = new Map<
        string,
        { readonly fn: AnyOperation; readonly deps: OperationDeps }
      >()
      return Operations.of({
        derive: Effect.fn("catalog.Operations.derive")((owner, operation, deps) =>
          tools.register(
            owner,
            derivedTool(operation, deps, () => SubscriptionRef.get(hook)),
          ),
        ),
        offer: Effect.fn("catalog.Operations.offer")((fn, deps) =>
          Effect.asVoid(
            Effect.acquireRelease(
              Effect.sync(() => functions.set(fn.id, { fn, deps })),
              () => Effect.sync(() => functions.delete(fn.id)),
            ),
          ),
        ),
        useRuns: Effect.fn("catalog.Operations.useRuns")((next) => SubscriptionRef.set(hook, next)),
        runTargets: Effect.fn("catalog.Operations.runTargets")(function* (run) {
          const facts = yield* (yield* SubscriptionRef.get(hook)).factsOf(run)
          const all: Array<LabelledRef> = []
          for (const ref of Object.values(facts?.targets ?? {}).flat()) {
            if (!all.some((it) => it.kind === ref.kind && it.id === ref.id)) all.push(ref)
          }
          return all
        }),
        prepare: Effect.fn("catalog.Operations.prepare")((id, choice, args) =>
          Effect.suspend(() => {
            const found = functions.get(id)
            return found === undefined
              ? refused(
                  TargetsMessages.text("functionUnknown", { id }),
                  OPERATION_TEXTS.unknownFunction(id),
                )
              : prepareCall(found.fn, found.deps, choice, args)
          }),
        ),
      })
    }),
  )
}
