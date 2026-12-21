import { NO_WOULD_DOS, WouldDo, type WouldDos as WouldDosValue } from "@daive/sdk/contracts"
import { Context, Effect, Layer, Schema, type Stream, SubscriptionRef } from "effect"
import { Home, Redactor } from "../../platform/index.ts"
import { type HeldWrite, heldOn } from "../domain/wouldDos.ts"

/** The folder of the home the runs' files are in: a run's held writes are kept beside it. */
const FOLDER = "runs"

/** `runs/<id>.would.json`: what a dry run held, version 1. */
const WouldFile = Schema.Struct({
  version: Schema.Literal(1),
  run: Schema.String,
  dropped: Schema.Int,
  items: Schema.Array(WouldDo),
})
type WouldFile = typeof WouldFile.Type

const nameOf = (run: string) => `${FOLDER}/${run}.would.json`

/**
 * What the dry runs held at Daive's doors (`Grant.shadow`), and nothing else: one file per run in
 * the home, `runs/<id>.would.json`, scrubbed of the vault's values, deleted with its run. Each hold
 * is written on disk before it answers, one at a time per run.
 */
export class WouldDos extends Context.Service<
  WouldDos,
  {
    /** Keeps `held` for its run: numbered, cut, scrubbed, on disk before it answers. */
    readonly hold: (held: HeldWrite) => Effect.Effect<WouldDo>
    /** What the run `run` held so far; nothing for a run that held nothing. */
    readonly of: (run: string) => Effect.Effect<WouldDosValue>
    /**
     * How many writes were held since the server started: at once, then each time one more is
     * (any run's), so that a reader that reads again on each misses none.
     */
    readonly changes: Stream.Stream<number>
    /** Deletes what the purged run `run` held. */
    readonly forget: (run: string) => Effect.Effect<void>
  }
>()("@daive/core/server/shadow/WouldDos") {
  static readonly layer = Layer.effect(
    WouldDos,
    Effect.gen(function* () {
      const home = yield* Home
      const redactor = yield* Redactor
      const held = yield* SubscriptionRef.make(0)

      const fileOf = (run: string) =>
        Effect.andThen(
          home.folder(FOLDER),
          Effect.orDie(
            home.file(nameOf(run), {
              schema: WouldFile,
              version: 1,
              empty: { version: 1, run, dropped: 0, items: [] } satisfies WouldFile,
            }),
          ),
        )

      const hold = Effect.fn("shadow.WouldDos.hold")(function* (write: HeldWrite) {
        const scrub = yield* redactor.scrubber
        const file = yield* fileOf(write.run)
        let item: WouldDo | undefined
        yield* file.update((kept) => {
          const made = heldOn(kept, write, scrub)
          item = made.item
          return { ...kept, ...made.next }
        })
        yield* SubscriptionRef.update(held, (count) => count + 1)
        // `update` ran its function before it answered.
        return item as WouldDo
      })

      const of = Effect.fn("shadow.WouldDos.of")(function* (run: string) {
        const kept = yield* (yield* fileOf(run)).read
        return kept.items.length === 0 && kept.dropped === 0
          ? NO_WOULD_DOS
          : { items: kept.items, dropped: kept.dropped }
      })

      const forget = Effect.fn("shadow.WouldDos.forget")(function* (run: string) {
        yield* home.remove(nameOf(run))
      })

      return WouldDos.of({
        hold,
        of,
        changes: SubscriptionRef.changes(held),
        forget,
      })
    }),
  )
}
