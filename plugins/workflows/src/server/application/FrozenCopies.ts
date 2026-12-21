import { PluginFiles } from "@daive/sdk/server"
import { Context, Effect, Layer, Schema } from "effect"
import { RunWorkflow } from "../../shared/rpcs.ts"

/** One frozen copy, as its file keeps it. */
const FrozenFile = Schema.Struct({ version: Schema.Literal(1), copy: Schema.NullOr(RunWorkflow) })
type FrozenFile = typeof FrozenFile.Type

const EMPTY: FrozenFile = { version: 1, copy: null }

const nameOf = (run: string) => `runs/${run}.json`

/**
 * The frozen copy of the workflow each run runs (`runs/<run>.json` of the plugin's data, never in
 * git): written as it begins, read again by `resume` and `reattach`, so that a workflow changed or
 * deleted meanwhile changes nothing of a run under way. Deleted when the core forgets the run.
 */
export class FrozenCopies extends Context.Service<
  FrozenCopies,
  {
    /** The copy of `run`; `null` when it has none. */
    readonly read: (run: string) => Effect.Effect<RunWorkflow | null>
    readonly write: (run: string, copy: RunWorkflow) => Effect.Effect<void>
    readonly forget: (run: string) => Effect.Effect<void>
  }
>()("@daive/plugin-workflows/FrozenCopies") {
  static readonly layer = Layer.effect(
    FrozenCopies,
    Effect.gen(function* () {
      const files = yield* PluginFiles
      // A copy written by a newer Daive is never read as none, nor written over: it reads as none
      // here, and a write leaves it as it is.
      const fileOf = (run: string) =>
        files
          .file(nameOf(run), { schema: FrozenFile, version: 1, empty: EMPTY })
          .pipe(Effect.option)

      const read = Effect.fn("workflows.FrozenCopies.read")(function* (run: string) {
        const file = yield* fileOf(run)
        return file._tag === "None" ? null : (yield* file.value.read).copy
      })
      const write = Effect.fn("workflows.FrozenCopies.write")(function* (
        run: string,
        copy: RunWorkflow,
      ) {
        const file = yield* fileOf(run)
        if (file._tag === "Some") yield* file.value.write({ version: 1, copy })
      })
      const forget = Effect.fn("workflows.FrozenCopies.forget")(function* (run: string) {
        yield* files.remove(nameOf(run))
      })
      return FrozenCopies.of({ read, write, forget })
    }),
  )
}
