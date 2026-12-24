import type { Run } from "@daive/sdk/contracts"
import { defineServerPlugin, Runs, SessionRules } from "@daive/sdk/server"
import { Effect, Layer, Option, Stream } from "effect"
import {
  LoopRpcs,
  type LoopRun,
  type LoopRunHead,
  type LoopView,
  RUNS_LISTED,
} from "../shared/index.ts"
import { LoopsPlugin } from "../shared/plugin.ts"
import { registerCheckTool } from "./application/checkTool.ts"
import { LoopCraft } from "./application/craft.ts"
import { LoopFiles } from "./application/LoopFiles.ts"
import { LoopRuns } from "./application/LoopRuns.ts"
import { LOOP_KIND, registerLoopKind } from "./application/loopKind.ts"
import { redirectOf } from "./domain/redirect.ts"

export { defOf, entriesOf, LoopFiles } from "./application/LoopFiles.ts"
export { LoopRuns, NOT_CURRENT } from "./application/LoopRuns.ts"
export { LOOP_DEF, LOOP_KIND, makeLoopKind, measuredOf } from "./application/loopKind.ts"
export * from "./domain/follow.ts"
export * from "./domain/redirect.ts"
export * from "./domain/roundText.ts"

/** What the web gets of a loop: neither the tails of the check nor my words. */
const viewOf = ({ tails: _tails, words: _words, ...view }: LoopRun): LoopView => view

/** What a run was launched with, from its inputs, which never change once it is made. */
const headOf = (run: Run): LoopRunHead => {
  const textOf = (name: string): string | null => {
    const value = run.inputs.find((input) => input.name === name)?.value
    return typeof value === "string" && value.trim() !== "" ? value.trim() : null
  }
  return {
    run: run.id,
    goal: textOf("goal") ?? "",
    check: textOf("check"),
    until: textOf("until"),
  }
}

/** The calls of the pages and of a loop's panel: a hand over to `LoopRuns` and `LoopFiles`. */
const Handlers = LoopRpcs.toLayer(
  Effect.gen(function* () {
    const loops = yield* LoopRuns
    const files = yield* LoopFiles
    const runs = yield* Runs
    return LoopRpcs.of({
      WatchLoopRun: ({ run }) =>
        loops.watch(run).pipe(Stream.map((loop) => (loop === null ? null : viewOf(loop)))),
      ReadRoundOutput: ({ run, n }) =>
        loops.watch(run).pipe(
          Stream.runHead,
          Effect.map(
            (loop) =>
              (loop._tag === "Some" ? loop.value : null)?.tails.findLast((one) => one.n === n)
                ?.text ?? null,
          ),
        ),
      OrderLoop: ({ run, order }) => loops.order(run, order),
      WatchLoopHeads: () =>
        runs.changes.pipe(
          Stream.map((all) =>
            all
              .filter((run) => run.subject.kind === LOOP_KIND)
              .toSorted((a, b) => b.createdAt - a.createdAt)
              .slice(0, RUNS_LISTED)
              .map((run) => run.id),
          ),
          Stream.changesWith((a, b) => a.length === b.length && a.every((id, n) => id === b[n])),
          // A run purged since the list was read is left out.
          Stream.mapEffect((ids) =>
            Effect.forEach(ids, (id) => runs.get(id).pipe(Effect.map(headOf), Effect.option)),
          ),
          Stream.map((heads) => heads.flatMap(Option.toArray)),
        ),
      WatchLoops: () => files.entries,
      SaveLoop: ({ name, document, base }) => files.save(name, document, base),
      DeleteLoop: ({ name, base }) => files.remove(name, base),
    })
  }),
)

/** The `loop` kind of action and the `check` tool, for as long as the plugin is loaded. */
const Kind = Layer.effectDiscard(Effect.andThen(registerLoopKind, registerCheckTool))

/** What a session that can launch reads when it calls a wake-up that dies with its process. */
const Redirect = Layer.effectDiscard(
  Effect.gen(function* () {
    yield* (yield* SessionRules).redirect(redirectOf)
  }),
)

/**
 * The server side of loops: the `loop` kind of action (`loop:new`, and one action per loop I keep,
 * `LoopFiles`), its state per run (`LoopRuns`), the tool `loops_check` given to the session a loop works in, the sentence a session reads
 * when it calls a wake-up of Claude Code's own, and the calls of its pages.
 */
export default defineServerPlugin(LoopsPlugin, {
  layer: Layer.mergeAll(Handlers, Kind, Redirect, LoopCraft).pipe(
    Layer.provideMerge(Layer.mergeAll(LoopRuns.layer, LoopFiles.layer)),
  ),
})
