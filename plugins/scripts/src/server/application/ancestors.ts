import type { Run } from "@daive/sdk/contracts"
import type { Runs } from "@daive/sdk/server"
import { Effect } from "effect"
import { ANCESTORS_READ } from "../domain/calls.ts"

/** The runs a run is a step of, the nearest first, and whether the chain was read to its root. */
export interface Ancestors {
  readonly runs: ReadonlyArray<Run>
  /** `false` when the chain goes on past `ANCESTORS_READ`, or a parent is no longer kept. */
  readonly complete: boolean
}

/** The runs `run` is a step of, read from `runs`, `ANCESTORS_READ` at most. */
export const ancestorsOf = (runs: Runs["Service"], run: Run): Effect.Effect<Ancestors> =>
  Effect.gen(function* () {
    const found: Array<Run> = []
    let parent = run.parent
    while (parent !== null && found.length < ANCESTORS_READ) {
      const read = yield* Effect.option(runs.get(parent))
      if (read._tag === "None") break
      found.push(read.value)
      parent = read.value.parent
    }
    return { runs: found, complete: parent === null }
  })
