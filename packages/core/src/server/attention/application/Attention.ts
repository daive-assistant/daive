import { AttentionMessages, type AttentionView, Refused } from "@daive/sdk/contracts"
import { Clock, Context, Effect, Layer, Ref, Semaphore, Stream, SubscriptionRef } from "effect"
import { Alarms } from "../../clock/index.ts"
import { Home } from "../../platform/index.ts"
import {
  ATTENTION_FILE_NAME,
  ATTENTION_FILE_SPEC,
  hiddenOf,
  nextSnoozeOf,
  snoozesOf,
  withHidden,
  withSnooze,
} from "../domain/attentionFile.ts"
import { type AttentionInputsValue, doneOf, factsOf } from "../domain/facts.ts"
import { rank } from "../domain/rank.ts"
import { AttentionInputs } from "../ports/AttentionInputs.ts"

/** The owner of the clock's alarm of the desk, and its one alarm: the next snooze that is over. */
export const DESK_ALARM_OWNER = "desk"
export const SNOOZE_ALARM = `${DESK_ALARM_OWNER}/snooze`

/**
 * What waits for me, ranked: one fiber reads the inputs and ranks them on every change; the view
 * is served at once, then on every change of it, never twice the same. What I did to its lines is
 * kept in `attention.json`, by their ids. A snooze brings its line back at its time: the clock
 * (`desk/snooze`, one alarm, set to the soonest) rings, and the lines are ranked again. It is set
 * again from the file when the server starts, so that a snooze over while it was off comes back
 * at once.
 */
export class Attention extends Context.Service<
  Attention,
  {
    /** The ranked view at once, then on every change of it (never twice the same). */
    readonly view: Stream.Stream<AttentionView>
    /**
     * Snoozes the line `id` until `until`; `null` brings it back, and so does a time that is not
     * in the future. Refused when the line no longer waits.
     */
    readonly snooze: (id: string, until: number | null) => Effect.Effect<void, Refused>
    /**
     * Does the `done` of each line `ids`: dismisses a broken run, reads a notice (and those of a
     * run's sessions), hides a session a restart cut. One no longer there, or with no `done`, is
     * skipped.
     */
    readonly done: (ids: ReadonlyArray<string>) => Effect.Effect<void>
  }
>()("@daive/core/server/attention/Attention") {
  static readonly layer = Layer.effect(
    Attention,
    Effect.gen(function* () {
      const inputs = yield* AttentionInputs
      const alarms = yield* Alarms
      const file = yield* (yield* Home).file(ATTENTION_FILE_NAME, ATTENTION_FILE_SPEC)
      const latest = yield* Ref.make<AttentionInputsValue | null>(null)
      const ranked = yield* SubscriptionRef.make<AttentionView | null>(null)
      // One ranking at a time: a view computed before a hide is never set after it.
      const ranking = yield* Semaphore.make(1)

      /** When the alarm of the snoozes is set for: `undefined` before it was, `null` when none is. */
      const armed = yield* Ref.make<number | null | undefined>(undefined)

      /** Sets the alarm to the soonest snooze still asleep, or forgets it when none is. */
      const arm = (next: number | null) =>
        Effect.gen(function* () {
          if ((yield* Ref.get(armed)) === next) return
          yield* Ref.set(armed, next)
          if (next === null) yield* alarms.cancel(SNOOZE_ALARM)
          else {
            yield* alarms.set({
              id: SNOOZE_ALARM,
              when: { _tag: "Once", at: next },
              late: { run: "once", within: null },
              since: 0,
            })
          }
        })

      /** Ranks the latest inputs with what I hid and snoozed, now; the alarm follows. No lock. */
      const rankNow = Effect.gen(function* () {
        const content = yield* file.read
        const now = yield* Clock.currentTimeMillis
        yield* arm(nextSnoozeOf(content, now))
        const value = yield* Ref.get(latest)
        if (value === null) return
        yield* SubscriptionRef.set(
          ranked,
          rank(factsOf(value, hiddenOf(content)), snoozesOf(content, now), now),
        )
      })
      const rankAgain = ranking.withPermits(1)(rankNow)

      // A snooze over rings: its line comes back, and the alarm is set to the next one.
      yield* alarms.handle(DESK_ALARM_OWNER, () => rankAgain)
      yield* rankAgain

      yield* Effect.forkScoped(
        Stream.runForEach(inputs.changes, (value) =>
          Ref.set(latest, value).pipe(Effect.andThen(rankAgain)),
        ),
      )

      return Attention.of({
        view: SubscriptionRef.changes(ranked).pipe(
          Stream.filter((view): view is AttentionView => view !== null),
          Stream.changesWith((a, b) => JSON.stringify(a) === JSON.stringify(b)),
        ),

        snooze: Effect.fn("attention.Attention.snooze")(function* (
          id: string,
          until: number | null,
        ) {
          yield* ranking.withPermits(1)(
            Effect.gen(function* () {
              const view = yield* SubscriptionRef.get(ranked)
              const known = [...(view?.items ?? []), ...(view?.snoozed ?? [])].some(
                (item) => item.id === id,
              )
              if (!known) {
                return yield* new Refused({ message: AttentionMessages.text("snooze.gone") })
              }
              const now = yield* Clock.currentTimeMillis
              yield* file.update((content) => withSnooze(content, id, until, now))
              yield* rankNow
            }),
          )
        }),

        done: Effect.fn("attention.Attention.done")(function* (ids: ReadonlyArray<string>) {
          const value = yield* Ref.get(latest)
          if (value === null) return
          const facts = factsOf(value, hiddenOf(yield* file.read))
          const todo = doneOf(value, facts, ids)
          yield* Effect.forEach(todo.dismiss, inputs.dismissRun, { discard: true })
          if (todo.read.length > 0) yield* inputs.markRead(todo.read)
          if (todo.hide.length > 0) {
            const now = yield* Clock.currentTimeMillis
            yield* file.update((content) => withHidden(content, todo.hide, now))
            yield* rankAgain
          }
        }),
      })
    }),
  )
}
