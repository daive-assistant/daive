import { isEnded, Refused } from "@daive/sdk/contracts"
import { defineServerPlugin, Runs } from "@daive/sdk/server"
import { Effect, Layer, Stream } from "effect"
import { WorkflowsMessages } from "../messages.ts"
import { WorkflowsPlugin } from "../shared/plugin.ts"
import { WorkflowRpcs } from "../shared/rpcs.ts"
import { documentDigest } from "../shared/writes.ts"
import { AuthorTools, makeOpenAuthor } from "./application/Author.ts"
import { Bench } from "./application/Bench.ts"
import { WorkflowCraft } from "./application/craft.ts"
import { FrozenCopies } from "./application/FrozenCopies.ts"
import { WorkflowPermissions } from "./application/permissions.ts"
import { Traces } from "./application/Traces.ts"
import { editedOf, WorkflowDrafts } from "./application/WorkflowDrafts.ts"
import { WorkflowFiles } from "./application/WorkflowFiles.ts"
import { WriteApprovals } from "./application/WriteApprovals.ts"
import { registerWorkflowKind } from "./application/workflowKind.ts"
import { WORKFLOW_KIND } from "./domain/defs.ts"

export { AUTHOR_TOOLS, authorInstructions } from "./application/Author.ts"
export { Bench } from "./application/Bench.ts"
export { runEngine } from "./application/engine.ts"
export { FrozenCopies } from "./application/FrozenCopies.ts"
export { NO_TRACE, Traces } from "./application/Traces.ts"
export { WorkflowDrafts } from "./application/WorkflowDrafts.ts"
export { WorkflowFiles } from "./application/WorkflowFiles.ts"
export { WriteApprovals } from "./application/WriteApprovals.ts"
export { makeWorkflowKind } from "./application/workflowKind.ts"
export * from "./domain/defs.ts"
export * from "./domain/fates.ts"

/** The workflows' RPCs: a hand over to the files, the bench and the frozen copies. */
const Handlers = WorkflowRpcs.toLayer(
  Effect.gen(function* () {
    const files = yield* WorkflowFiles
    const frozen = yield* FrozenCopies
    const drafts = yield* WorkflowDrafts
    const bench = yield* Bench
    const approvals = yield* WriteApprovals
    const runs = yield* Runs
    const openAuthor = yield* makeOpenAuthor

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
        Stream.zipLatestAll(files.defs, lastCosts, drafts.changes).pipe(
          Stream.map(([defs, costs, open]) =>
            defs.map((one) => ({
              ...one.entry,
              lastCostUsd: costs.get(one.entry.name)?.cost ?? null,
              draft: open.find((draft) => editedOf(draft.origin) === one.entry.name)?.id ?? null,
            })),
          ),
        ),
      DeleteWorkflow: ({ name }) => files.remove(name),
      WatchApprovals: () => approvals.changes,
      ApproveWrites: ({ name, digest }) =>
        Effect.gen(function* () {
          const document = (yield* files.get(name))?.entry.document ?? null
          if (document === null) {
            return yield* new Refused({
              message: WorkflowsMessages.text("refused.unknown", { name }),
            })
          }
          if (documentDigest(document) !== digest) {
            return yield* new Refused({ message: WorkflowsMessages.text("refused.changed") })
          }
          yield* approvals.approve(name, document)
        }),
      WatchBenches: () => drafts.changes,
      OpenBench: ({ id, from }) => bench.open(id, from),
      WatchBench: ({ id }) => bench.watch(id),
      WriteBench: ({ id, document, base }) => bench.write(id, document, base),
      KeepBench: (input) => bench.keep(input),
      DiscardBench: ({ id }) => bench.discard(id),
      OpenAuthor: ({ draft, fresh, title }) => openAuthor({ draft, fresh, title }),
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
 * (`<project>/workflows/`), the bench's drafts (`<data>/drafts/<id>/workflow.json`), the
 * `workflow` kind of action that runs them, the frozen copy of each run's workflow, the trace of
 * each bench's last try in its data, and Claude beside the bench, which writes its draft (the
 * Author and its tools, which read).
 */
export default defineServerPlugin(WorkflowsPlugin, {
  layer: Layer.mergeAll(Handlers, Kind, AuthorTools, WorkflowCraft, WorkflowPermissions).pipe(
    Layer.provideMerge(Bench.layer),
    Layer.provideMerge(WriteApprovals.layer),
    Layer.provideMerge(FrozenCopies.layer),
    Layer.provideMerge(Traces.layer),
    Layer.provideMerge(WorkflowDrafts.layer),
    Layer.provideMerge(WorkflowFiles.layer),
  ),
})
