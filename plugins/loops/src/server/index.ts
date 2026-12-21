import { defineServerPlugin, SessionRules } from "@daive/sdk/server"
import { Effect, Layer, Stream } from "effect"
import { LoopRpcs, type LoopRun, type LoopView } from "../shared/index.ts"
import { LoopsPlugin } from "../shared/plugin.ts"
import { registerCheckTool } from "./application/checkTool.ts"
import { LoopRuns } from "./application/LoopRuns.ts"
import { registerLoopKind } from "./application/loopKind.ts"
import { redirectOf } from "./domain/redirect.ts"

export { LoopRuns, NOT_CURRENT } from "./application/LoopRuns.ts"
export { LOOP_DEF, LOOP_KIND, makeLoopKind, measuredOf } from "./application/loopKind.ts"
export * from "./domain/follow.ts"
export * from "./domain/redirect.ts"
export * from "./domain/roundText.ts"

/** What the web gets of a loop: neither the tails of the check nor my words. */
const viewOf = ({ tails: _tails, words: _words, ...view }: LoopRun): LoopView => view

/** The calls of a loop's page: a hand over to `LoopRuns`. */
const Handlers = LoopRpcs.toLayer(
  Effect.gen(function* () {
    const loops = yield* LoopRuns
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
 * The server side of loops: the `loop` kind of action (one action, `loop:new`), its state per run
 * (`LoopRuns`), the tool `loops_check` given to the session a loop works in, the sentence a session reads
 * when it calls a wake-up of Claude Code's own, and the calls of its page.
 */
export default defineServerPlugin(LoopsPlugin, {
  layer: Layer.mergeAll(Handlers, Kind, Redirect).pipe(Layer.provideMerge(LoopRuns.layer)),
})
