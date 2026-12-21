import type { CatalogSnapshot, TargetRef, Trust } from "@daive/sdk/contracts"
import { type ActionKind, Catalog, Events, RunFailed, type RunScope, Runs } from "@daive/sdk/server"
import { Effect, Option, Stream } from "effect"
import { WorkflowsMessages } from "../../messages.ts"
import type { Trusted } from "../../shared/refs.ts"
import type { RunWorkflow } from "../../shared/rpcs.ts"
import { WORKFLOW_KIND } from "../domain/defs.ts"
import { runEngine, type WorkflowTarget } from "./engine.ts"
import { FrozenCopies } from "./FrozenCopies.ts"
import { WorkflowFiles } from "./WorkflowFiles.ts"

const missing = (name: string) =>
  new RunFailed({ message: WorkflowsMessages.text("run.missing", { name }) })

/**
 * The `workflow` kind of action: its definitions are the workflow files, checked against the
 * catalog; a run is the engine, replayed on the run's step journal, on a frozen copy of the
 * workflow written as it began. `start`, `resume` and `reattach` are that one function. Exclusive
 * on its target unless the workflow says `shared`; its effects are the strongest of its steps; a
 * dry run holds its writes (a write held back gives `{}`, and a step that needs it stops the try).
 * Not a subagent: a workflow stays a run.
 */
export const makeWorkflowKind = Effect.gen(function* () {
  const files = yield* WorkflowFiles
  const frozen = yield* FrozenCopies
  const catalog = yield* Catalog
  const events = yield* Events
  const runs = yield* Runs

  /** The copy the run runs: the one it froze, or the workflow of now, frozen as it begins. */
  const copyOf = (scope: RunScope) =>
    Effect.gen(function* () {
      const kept = yield* frozen.read(scope.run.id)
      if (kept !== null) return kept
      const name = scope.run.subject.name
      const found = yield* files.get(name)
      if (found === undefined || found.entry.document === null) {
        return yield* missing(name)
      }
      if (found.entry.issues.length > 0) {
        return yield* new RunFailed({ message: WorkflowsMessages.text("run.invalid", { name }) })
      }
      const copy: RunWorkflow = { name, document: found.entry.document, bench: null }
      yield* frozen.write(scope.run.id, copy)
      return copy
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
      fields.title ??= { value: read.value.title, trust: outside ? "outside" : "team" }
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
      const snapshot = yield* Stream.runHead(catalog.changes).pipe(
        Effect.flatMap((found) =>
          Option.isSome(found)
            ? Effect.succeed(found.value)
            : Effect.fail(missing(scope.run.subject.name)),
        ),
      )
      const target = yield* targetOf(scope, snapshot)
      yield* runEngine({
        scope,
        document: copy.document,
        catalog: snapshot,
        target,
        readTarget: (ref) => fieldsOf(ref, snapshot),
        nextEvent,
        readRun: (id) => runs.get(id).pipe(Effect.orElseSucceed(() => null)),
      })
    })

  const kind: ActionKind = {
    kind: WORKFLOW_KIND,
    label: WorkflowsMessages.text("kind"),
    plural: WorkflowsMessages.text("kindPlural"),
    // Its writes go through the core's doors, and its children are dry runs of their own.
    dryRuns: true,
    definitions: files.defs.pipe(Stream.map((all) => all.flatMap((one) => one.def ?? []))),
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
