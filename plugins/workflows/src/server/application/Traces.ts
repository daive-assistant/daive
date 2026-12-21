import { PluginFiles } from "@daive/sdk/server"
import { Context, Effect, Layer } from "effect"
import { Trace } from "../../shared/rpcs.ts"

/** A bench that never tried anything: nothing to start again from. */
export const NO_TRACE: Trace = { version: 1, request: null, run: null, adopt: {}, items: null }

const nameOf = (id: string) => `traces/${id}.json`

/**
 * What each bench keeps of its last try (`traces/<id>.json` of the plugin's data, beside its
 * draft, never in git): the `Reuse` of its next try is made from it. Deleted with its draft.
 */
export class Traces extends Context.Service<
  Traces,
  {
    /** The trace of the bench `id`; `NO_TRACE` when it has none (or one of a newer Daive). */
    readonly read: (id: string) => Effect.Effect<Trace>
    readonly write: (id: string, trace: Trace) => Effect.Effect<void>
    readonly forget: (id: string) => Effect.Effect<void>
  }
>()("@daive/plugin-workflows/Traces") {
  static readonly layer = Layer.effect(
    Traces,
    Effect.gen(function* () {
      const files = yield* PluginFiles
      // A trace written by a newer Daive is never read as none and written over: it reads as
      // none here, and a write leaves it as it is.
      const fileOf = (id: string) =>
        files.file(nameOf(id), { schema: Trace, version: 1, empty: NO_TRACE }).pipe(Effect.option)

      const read = Effect.fn("workflows.Traces.read")(function* (id: string) {
        const file = yield* fileOf(id)
        return file._tag === "None" ? NO_TRACE : yield* file.value.read
      })
      const write = Effect.fn("workflows.Traces.write")(function* (id: string, trace: Trace) {
        const file = yield* fileOf(id)
        if (file._tag === "Some") yield* file.value.write(trace)
      })
      const forget = Effect.fn("workflows.Traces.forget")(function* (id: string) {
        yield* files.remove(nameOf(id))
      })
      return Traces.of({ read, write, forget })
    }),
  )
}
