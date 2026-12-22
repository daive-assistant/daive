import { PluginFiles } from "@daive/sdk/server"
import { Clock, Context, Effect, Layer, Schema, Stream, SubscriptionRef } from "effect"
import type { WorkflowDocument } from "../../shared/document.ts"
import { approvedWrites, documentDigest } from "../../shared/writes.ts"

const ApprovalsFile = Schema.Struct({
  version: Schema.Literal(1),
  /** By workflow: the digest of the document I approved (`documentDigest`), and when. */
  workflows: Schema.Record(
    Schema.String,
    Schema.Struct({ digest: Schema.String, at: Schema.Number }),
  ),
})

const NONE: typeof ApprovalsFile.Type = { version: 1, workflows: {} }

/**
 * The workflows whose allowed writes (`writes` of the document) I approved on this machine, kept in
 * `approvals.json` of the plugin's data, never in git. An approval holds for the document as it was,
 * whole: one a `git pull` or a hand edit changed asks before each write again. Two callers write
 * it, both a gesture of mine: `KeepBench` (I saved it) and `ApproveWrites`. No call a script or a
 * session can make reaches it.
 *
 * A file a newer Daive wrote is never written over: nothing is then approved.
 */
export class WriteApprovals extends Context.Service<
  WriteApprovals,
  {
    /** The digest I approved, by workflow, at once and after each approval. */
    readonly changes: Stream.Stream<Readonly<Record<string, string>>>
    /** The writes of `document` that leave without asking me, as the workflow `name` runs it. */
    readonly allowed: (
      name: string,
      document: WorkflowDocument,
    ) => Effect.Effect<ReadonlySet<string>>
    readonly approve: (name: string, document: WorkflowDocument) => Effect.Effect<void>
  }
>()("@daive/plugin-workflows/WriteApprovals") {
  static readonly layer = Layer.effect(
    WriteApprovals,
    Effect.gen(function* () {
      const files = yield* PluginFiles
      const opened = yield* Effect.cached(
        files
          .file("approvals.json", { schema: ApprovalsFile, version: 1, empty: NONE, mode: 0o600 })
          .pipe(
            Effect.tapError((tooNew) =>
              Effect.logWarning(
                `The workflows' approvals were written by a newer Daive (${tooNew.path}): every write asks.`,
              ),
            ),
            Effect.option,
          ),
      )
      const revision = yield* SubscriptionRef.make(0)

      const digests = Effect.gen(function* () {
        const file = yield* opened
        if (file._tag === "None") return {}
        const { workflows } = yield* file.value.read
        return Object.fromEntries(
          Object.entries(workflows).map(([name, one]) => [name, one.digest]),
        )
      })

      const allowed = Effect.fn("workflows.WriteApprovals.allowed")(function* (
        name: string,
        document: WorkflowDocument,
      ) {
        return approvedWrites(document, name, yield* digests)
      })
      const approve = Effect.fn("workflows.WriteApprovals.approve")(function* (
        name: string,
        document: WorkflowDocument,
      ) {
        const file = yield* opened
        if (file._tag === "None") return
        const at = yield* Clock.currentTimeMillis
        const approval = { digest: documentDigest(document), at }
        yield* file.value.update((now) => ({
          ...now,
          workflows: { ...now.workflows, [name]: approval },
        }))
        yield* SubscriptionRef.update(revision, (count) => count + 1)
      })
      return WriteApprovals.of({
        changes: SubscriptionRef.changes(revision).pipe(Stream.mapEffect(() => digests)),
        allowed,
        approve,
      })
    }),
  )
}
