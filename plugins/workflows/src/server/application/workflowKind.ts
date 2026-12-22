import { StepCode } from "@daive/plugin-scripts/server"
import type { CatalogSnapshot, RunStepValues, TargetRef, Trust } from "@daive/sdk/contracts"
import { BUILTIN_FIELDS } from "@daive/sdk/contracts"
import { type ActionKind, Catalog, Events, RunFailed, type RunScope, Runs } from "@daive/sdk/server"
import { Effect, Option, Stream } from "effect"
import { WorkflowsMessages } from "../../messages.ts"
import { keyOfStep } from "../../shared/bench.ts"
import { allSteps, type WorkflowDocument } from "../../shared/document.ts"
import type { Trusted } from "../../shared/refs.ts"
import type { RunWorkflow } from "../../shared/rpcs.ts"
import { defsChanges, usedOf, WORKFLOW_KIND, type WorkflowDef } from "../domain/defs.ts"
import { benchRoute } from "./Bench.ts"
import { runEngine, type WorkflowTarget } from "./engine.ts"
import { FrozenCopies } from "./FrozenCopies.ts"
import { Traces } from "./Traces.ts"
import { DRAFT_PREFIX, draftOfName, WorkflowDrafts } from "./WorkflowDrafts.ts"
import { WorkflowFiles } from "./WorkflowFiles.ts"
import { WriteApprovals } from "./WriteApprovals.ts"

const missing = (name: string) =>
  new RunFailed({ message: WorkflowsMessages.text("run.missing", { name }) })

/**
 * The `workflow` kind of action: its definitions are the workflow files, checked against the
 * catalog; a run is the engine, replayed on the run's step journal, on a frozen copy of the
 * workflow written as it began. `start`, `resume` and `reattach` are that one function. Exclusive
 * on its target unless the workflow says `shared`; its effects are the strongest of its steps; a
 * dry run holds its writes (a write held back gives `{}`, and a step that needs it stops the try).
 * Not a subagent: a workflow stays a run. The bench's drafts are actions only I launch
 * (`unlisted`, `workflow:draft-<id>`): a try of one keeps its trace, and its heads once it ends.
 */
export const makeWorkflowKind = Effect.gen(function* () {
  const files = yield* WorkflowFiles
  const drafts = yield* WorkflowDrafts
  const traces = yield* Traces
  const frozen = yield* FrozenCopies
  const approvals = yield* WriteApprovals
  const catalog = yield* Catalog
  const events = yield* Events
  const runs = yield* Runs
  // Scripts, when the project lists it: what runs a step's code.
  const stepCode = yield* Effect.serviceOption(StepCode)

  /**
   * The drafts as actions, checked as the workflows are, with the workflows of the project beside
   * them (a draft may call a workflow, never a draft).
   */
  const draftDefs: Stream.Stream<ReadonlyArray<WorkflowDef>> = defsChanges(
    Stream.zipLatest(files.files, drafts.files).pipe(
      Stream.map(([project, benches]) => [...project, ...benches]),
    ),
    catalog.changes,
  ).pipe(Stream.map((all) => all.filter((one) => one.entry.name.startsWith(DRAFT_PREFIX))))

  /** The definition of `name` now: a workflow of the project, or a draft. */
  const defOf = (name: string) =>
    draftOfName(name) === null
      ? files.get(name)
      : Effect.map(Stream.runHead(draftDefs), (found) =>
          Option.getOrElse(found, () => []).find((one) => one.entry.name === name),
        )

  /** The catalog as it is now, for a run of the workflow `name`. */
  const catalogNow = (name: string) =>
    Stream.runHead(catalog.changes).pipe(
      Effect.flatMap((found) =>
        Option.isSome(found) ? Effect.succeed(found.value) : Effect.fail(missing(name)),
      ),
    )

  /**
   * The copy the run runs: the one it froze, or the workflow of now, frozen as it begins. A try of
   * a bench keeps its trace as it begins: the next try starts again from it.
   */
  const copyOf = (scope: RunScope) =>
    Effect.gen(function* () {
      const kept = yield* frozen.read(scope.run.id)
      if (kept !== null) return kept
      const name = scope.run.subject.name
      const found = yield* defOf(name)
      if (found === undefined || found.entry.document === null) {
        return yield* missing(name)
      }
      if (found.entry.issues.length > 0) {
        return yield* new RunFailed({ message: WorkflowsMessages.text("run.invalid", { name }) })
      }
      const variables = usedOf(found.entry.document, yield* catalogNow(name))
      const bench = draftOfName(name)
      const copy: RunWorkflow = {
        name: bench === null ? name : null,
        document: found.entry.document,
        bench,
        ...(variables.length === 0 ? {} : { variables }),
      }
      yield* frozen.write(scope.run.id, copy)
      if (bench !== null) {
        const reuse = scope.run.request.reuse ?? null
        yield* traces.write(bench, {
          version: 1,
          request: scope.run.request,
          run: scope.run.id,
          adopt: reuse?.adopt ?? {},
          items: reuse?.items ?? null,
        })
      }
      return copy
    })

  /**
   * The heads of a bench's try, kept beside its trace once it stops, while it is its last; and
   * the values of each step at the key the bench reads it by, for Claude (`read_last_try`).
   */
  const keepTried = (scope: RunScope, bench: string, document: WorkflowDocument) =>
    Effect.gen(function* () {
      const trace = yield* traces.read(bench)
      if (trace.run !== scope.run.id) return
      const heads = yield* scope.steps.all
      yield* traces.writeTried(bench, scope.run.id, heads)
      const values: Record<string, RunStepValues> = {}
      for (const { step } of allSteps(document.steps)) {
        const key = keyOfStep(document, step.id)
        if (key === null || !heads.has(key)) continue
        values[key] = yield* scope.steps.read(key)
      }
      yield* traces.writeTriedValues(bench, scope.run.id, values)
    })

  /**
   * The fields of the target `ref` as the catalog reads it now, with their trust; `null` when it
   * cannot be read. Never through the run's stores, which would mark the run `readOutside`.
   */
  const fieldsOf = (ref: TargetRef, snapshot: CatalogSnapshot) =>
    Effect.gen(function* () {
      const read = yield* Effect.option(catalog.resolve({ kind: ref.kind, id: ref.id }))
      if (Option.isNone(read)) return null
      const info = snapshot.targetKinds.find((one) => one.kind === ref.kind)
      const outside = read.value.outside === true
      const fields: Record<string, Trusted> = {}
      for (const [name, value] of Object.entries(read.value.values)) {
        const declared: Trust = info?.fields.find((one) => one.name === name)?.trust ?? "own"
        fields[name] = { value, trust: outside && declared === "team" ? "outside" : declared }
      }
      // The fields every kind has are said by the target itself, never among its `values`.
      for (const name of BUILTIN_FIELDS) {
        const declared: Trust = info?.fields.find((one) => one.name === name)?.trust ?? "own"
        fields[name] ??= {
          value: read.value[name],
          trust: outside && declared === "team" ? "outside" : declared,
        }
      }
      return fields
    })

  /** Ends at the first event about `ref` dispatched after `since`. */
  const nextEvent = (ref: TargetRef, since: number) =>
    events.follow({ at: since, id: "" }).pipe(
      Stream.filter(
        (event) => event.entity?.kind === ref.kind && String(event.entity.id) === String(ref.id),
      ),
      Stream.runHead,
      Effect.asVoid,
    )

  /** The run's target as it is now, with its fields and their trust; `null` without one. */
  const targetOf = (scope: RunScope, snapshot: CatalogSnapshot) =>
    Effect.gen(function* () {
      const ref = Object.values(scope.run.targets).flat()[0]
      if (ref === undefined) return null
      const target: WorkflowTarget = { ref, fields: (yield* fieldsOf(ref, snapshot)) ?? {} }
      return target
    })

  const runWorkflow = (scope: RunScope) =>
    Effect.gen(function* () {
      const copy = yield* copyOf(scope)
      // The run keeps the variables it began with, whatever became of them since.
      const variables = copy.variables ?? []
      const snapshot = { ...(yield* catalogNow(scope.run.subject.name)), variables }
      const target = yield* targetOf(scope, snapshot)
      const engine = runEngine({
        scope,
        document: copy.document,
        catalog: snapshot,
        target,
        readTarget: (ref) => fieldsOf(ref, snapshot),
        nextEvent,
        // A draft is approved by nothing: every write of a try asks. Nor is a workflow that reads
        // a value I did not approve.
        allowedWrites:
          copy.name === null || variables.some((one) => !one.approved)
            ? new Set()
            : yield* approvals.allowed(copy.name, copy.document),
        readRun: (id) => runs.get(id).pipe(Effect.orElseSucceed(() => null)),
        runCode: Option.isNone(stepCode)
          ? null
          : ({ step, key, inputs, starting }) =>
              stepCode.value.run(scope, {
                // A draft's code is approved by nothing: what I try is not yet what I keep.
                approvedAs: copy.name === null ? null : `${copy.name}/${step.id}`,
                step: key,
                title: step.label ?? step.id,
                code: step.code.join("\n"),
                inputs,
                outputs: step.outputs ?? [],
                target: target?.ref ?? null,
                variables,
                ...(step.timeout === undefined ? {} : { timeout: step.timeout }),
                starting,
              }),
      })
      const bench = copy.bench
      yield* bench === null
        ? engine
        : Effect.ensuring(engine, keepTried(scope, bench, copy.document))
    })

  const kind: ActionKind = {
    kind: WORKFLOW_KIND,
    label: WorkflowsMessages.text("kind"),
    plural: WorkflowsMessages.text("kindPlural"),
    // Its writes go through the core's doors, and its children are dry runs of their own. The code
    // of a step runs for real, as a script's does.
    dryRuns: true,
    dryRunNotice: {
      before: WorkflowsMessages.text("dryRun.before"),
      after: WorkflowsMessages.text("dryRun.after"),
    },
    definitions: files.defs.pipe(Stream.map((all) => all.flatMap((one) => one.def ?? []))),
    // The drafts of the bench: I alone launch them, by its buttons; never a step of another run.
    unlisted: draftDefs.pipe(Stream.map((all) => all.flatMap((one) => one.def ?? []))),
    editorOf: (def) => {
      const bench = draftOfName(def.name)
      return bench === null ? `/p/workflows/w/${encodeURIComponent(def.name)}` : benchRoute(bench)
    },
    start: runWorkflow,
    resume: runWorkflow,
    reattach: runWorkflow,
    forget: (run) => frozen.forget(run),
  }
  return kind
})

/** Registers the `workflow` kind for as long as the plugin is loaded. */
export const registerWorkflowKind = Effect.gen(function* () {
  const catalog = yield* Catalog
  const kind = yield* makeWorkflowKind
  yield* catalog.registerActionKind(kind)
})
