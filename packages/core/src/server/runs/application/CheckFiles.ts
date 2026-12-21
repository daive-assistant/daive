import { NO_RUN_CHECKS, RunChecks } from "@daive/sdk/contracts"
import { Context, Effect, Layer, Schema } from "effect"
import { Home } from "../../platform/index.ts"
import { RUNS_FOLDER } from "./RunStore.ts"

const CheckFile = Schema.Struct({ version: Schema.Literal(1), checks: Schema.NullOr(RunChecks) })

/** `runs/<id>.checks.json`: what the checks of a run printed and how each ended, version 1. */
export const CHECK_FILE_SPEC = {
  schema: CheckFile,
  version: 1,
  empty: { version: 1, checks: null },
} as const

/** The name in the home of the checks file of the run `run`. */
export const checkFileOf = (run: string): string => `${RUNS_FOLDER}/${run}.checks.json`

/**
 * What the checks of each run kept: one file per run beside its own (`runs/<id>.checks.json`),
 * rewritten once a round ends, never with the run's record, which `RunStore` writes at every
 * change. A file of a newer Daive is read as nothing and never overwritten. Forgotten with the run
 * (`RunRetention.purge`).
 */
export class CheckFiles extends Context.Service<
  CheckFiles,
  {
    /** What the checks of `run` kept; `null` before their first round. */
    readonly read: (run: string) => Effect.Effect<RunChecks | null>
    /** Changes what the checks of `run` kept (`NO_RUN_CHECKS` before any); gives it as changed. */
    readonly update: (run: string, f: (checks: RunChecks) => RunChecks) => Effect.Effect<RunChecks>
    /** Deletes the file of a purged run. */
    readonly forget: (run: string) => Effect.Effect<void>
  }
>()("@daive/core/server/runs/CheckFiles") {
  static readonly layer = Layer.effect(
    CheckFiles,
    Effect.gen(function* () {
      const home = yield* Home
      yield* home.folder(RUNS_FOLDER)
      const fileOf = (run: string) => Effect.option(home.file(checkFileOf(run), CHECK_FILE_SPEC))

      return CheckFiles.of({
        read: Effect.fn("runs.CheckFiles.read")(function* (run: string) {
          const file = yield* fileOf(run)
          if (file._tag === "None") return null
          return (yield* file.value.read).checks
        }),
        update: Effect.fn("runs.CheckFiles.update")(function* (
          run: string,
          f: (checks: RunChecks) => RunChecks,
        ) {
          const file = yield* fileOf(run)
          if (file._tag === "None") {
            // A newer Daive's file: what it holds stays as it is.
            yield* Effect.logWarning(`The checks of run ${run} were kept by a newer Daive`)
            return f(NO_RUN_CHECKS)
          }
          const next = yield* file.value.update((held) => ({
            version: 1 as const,
            checks: f(held.checks ?? NO_RUN_CHECKS),
          }))
          return next.checks ?? NO_RUN_CHECKS
        }),
        forget: Effect.fn("runs.CheckFiles.forget")(function* (run: string) {
          yield* home.remove(checkFileOf(run))
        }),
      })
    }),
  )
}
