import { isEnded, Refused } from "@daive/sdk/contracts"
import { defineServerPlugin, Runs } from "@daive/sdk/server"
import { Effect, Layer, Stream } from "effect"
import { WorkflowsMessages } from "../messages.ts"
import { WorkflowsPlugin } from "../shared/plugin.ts"
import { WorkflowRpcs } from "../shared/rpcs.ts"
import { FrozenCopies } from "./application/FrozenCopies.ts"
import { Traces } from "./application/Traces.ts"
import { WorkflowFiles } from "./application/WorkflowFiles.ts"
import { registerWorkflowKind } from "./application/workflowKind.ts"
import { WORKFLOW_KIND } from "./domain/defs.ts"

export { runEngine } from "./application/engine.ts"
export { FrozenCopies } from "./application/FrozenCopies.ts"
export { NO_TRACE, Traces } from "./application/Traces.ts"
export { WorkflowFiles } from "./application/WorkflowFiles.ts"
export { makeWorkflowKind } from "./application/workflowKind.ts"
export * from "./domain/defs.ts"
export * from "./domain/fates.ts"

/** The workflows' RPCs: a hand over to the files and the frozen copies. */
const Handlers = WorkflowRpcs.toLayer(
  Effect.gen(function* () {
    const files = yield* WorkflowFiles
    const frozen = yield* FrozenCopies
    const runs = yield* Runs

    /** What the last ended run of each workflow cost, by name. */
    const lastCosts = runs.changes.pipe(
      Stream.map((all) => {
        const costs = new Map<string, { at: number; cost: number | null }>()
        for (const run of all) {
          if (run.subject.kind !== WORKFLOW_KIND || !isEnded(run.status)) continue
          const at = run.endedAt ?? run.updatedAt
          const held = costs.get(run.subject.name)
          if (held === undefined || held.at < at) {
            costs.set(run.subject.name, { at, cost: run.usage?.costUsd ?? null })
          }
        }
        return costs
      }),
    )

    return WorkflowRpcs.of({
      WatchWorkflows: () =>
        Stream.zipLatest(files.defs, lastCosts).pipe(
          Stream.map(([defs, costs]) =>
            defs.map((one) => ({
              ...one.entry,
              lastCostUsd: costs.get(one.entry.name)?.cost ?? null,
            })),
          ),
        ),
      DeleteWorkflow: ({ name }) => files.remove(name),
      ReadRunWorkflow: ({ run }) =>
        Effect.flatMap(frozen.read(run), (copy) =>
          copy === null
            ? Effect.fail(new Refused({ message: WorkflowsMessages.text("run.noCopy") }))
            : Effect.succeed(copy),
        ),
    })
  }),
)

/** The `workflow` kind of action, for as long as the plugin is loaded. */
const Kind = Layer.effectDiscard(registerWorkflowKind)

/**
 * The server side of the workflows: the files of the project's workflows
 * (`<project>/workflows/`), the `workflow` kind of action that runs them, the frozen copy of
 * each run's workflow and the trace of each bench's last try in its data.
 */
export default defineServerPlugin(WorkflowsPlugin, {
  layer: Layer.mergeAll(Handlers, Kind).pipe(
    Layer.provideMerge(FrozenCopies.layer),
    Layer.provideMerge(Traces.layer),
    Layer.provideMerge(WorkflowFiles.layer),
  ),
})
