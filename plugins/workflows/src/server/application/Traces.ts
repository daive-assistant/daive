import { RunStepHead, RunStepValues } from "@daive/sdk/contracts"
import { PluginFiles } from "@daive/sdk/server"
import { Context, Effect, Layer, Schema } from "effect"
import { Trace } from "../../shared/rpcs.ts"

/** A bench that never tried anything: nothing to start again from. */
export const NO_TRACE: Trace = { version: 1, request: null, run: null, adopt: {}, items: null }

const nameOf = (id: string) => `traces/${id}.json`

/**
 * The heads of a bench's last try as it ended (`traces/<id>.steps.json`): what the bench tells the
 * fates of its steps from, the core's journal being the run's own.
 */
const TriedFile = Schema.Struct({
  version: Schema.Literal(1),
  run: Schema.NullOr(Schema.String),
  heads: Schema.Array(RunStepHead),
})
type TriedFile = typeof TriedFile.Type

const NOT_TRIED: TriedFile = { version: 1, run: null, heads: [] }

const triedOf = (id: string) => `traces/${id}.steps.json`

/**
 * What each step was given and gave in a bench's last try that ended (`traces/<id>.values.json`),
 * by its key as the bench reads it (`keyOfStep`): what Claude reads with `read_last_try`, the
 * core's journal being readable only from inside its run.
 */
const TriedValuesFile = Schema.Struct({
  version: Schema.Literal(1),
  run: Schema.NullOr(Schema.String),
  values: Schema.Record(Schema.String, RunStepValues),
})
type TriedValuesFile = typeof TriedValuesFile.Type

const NO_VALUES: TriedValuesFile = { version: 1, run: null, values: {} }

const valuesOf = (id: string) => `traces/${id}.values.json`

/** The heads of a try, as the bench reads them back. */
export interface Tried {
  readonly run: string | null
  readonly heads: ReadonlyMap<string, RunStepHead>
}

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
    /** The heads of the last try of the bench `id` that ended, by key. */
    readonly tried: (id: string) => Effect.Effect<Tried>
    readonly writeTried: (
      id: string,
      run: string,
      heads: ReadonlyMap<string, RunStepHead>,
    ) => Effect.Effect<void>
    /** The values of the last try of the bench `id` that ended, by key; `{}` without one. */
    readonly triedValues: (id: string) => Effect.Effect<{
      readonly run: string | null
      readonly values: Readonly<Record<string, RunStepValues>>
    }>
    readonly writeTriedValues: (
      id: string,
      run: string,
      values: Readonly<Record<string, RunStepValues>>,
    ) => Effect.Effect<void>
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
      const triedFileOf = (id: string) =>
        files
          .file(triedOf(id), { schema: TriedFile, version: 1, empty: NOT_TRIED })
          .pipe(Effect.option)
      const tried = Effect.fn("workflows.Traces.tried")(function* (id: string) {
        const file = yield* triedFileOf(id)
        const read = file._tag === "None" ? NOT_TRIED : yield* file.value.read
        return {
          run: read.run,
          heads: new Map(read.heads.map((head) => [head.key, head])),
        } satisfies Tried
      })
      const writeTried = Effect.fn("workflows.Traces.writeTried")(function* (
        id: string,
        run: string,
        heads: ReadonlyMap<string, RunStepHead>,
      ) {
        const file = yield* triedFileOf(id)
        if (file._tag === "Some")
          yield* file.value.write({ version: 1, run, heads: [...heads.values()] })
      })
      const valuesFileOf = (id: string) =>
        files
          .file(valuesOf(id), { schema: TriedValuesFile, version: 1, empty: NO_VALUES })
          .pipe(Effect.option)
      const triedValues = Effect.fn("workflows.Traces.triedValues")(function* (id: string) {
        const file = yield* valuesFileOf(id)
        const read = file._tag === "None" ? NO_VALUES : yield* file.value.read
        return { run: read.run, values: read.values }
      })
      const writeTriedValues = Effect.fn("workflows.Traces.writeTriedValues")(function* (
        id: string,
        run: string,
        values: Readonly<Record<string, RunStepValues>>,
      ) {
        const file = yield* valuesFileOf(id)
        if (file._tag === "Some") yield* file.value.write({ version: 1, run, values })
      })
      const forget = Effect.fn("workflows.Traces.forget")(function* (id: string) {
        yield* files.remove(nameOf(id))
        yield* files.remove(triedOf(id))
        yield* files.remove(valuesOf(id))
      })
      return Traces.of({
        read,
        write,
        tried,
        writeTried,
        triedValues,
        writeTriedValues,
        forget,
      })
    }),
  )
}
