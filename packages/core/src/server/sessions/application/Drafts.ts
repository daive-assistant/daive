import type { SessionDraft } from "@daive/sdk/contracts"
import { Clock, Effect, Fiber, type Scope, type Stream, SubscriptionRef } from "effect"

/** The least time between two drafts shown: at most 10 a second. */
export const DRAFT_EVERY_MS = 100

/**
 * The block Claude is writing in one session, kept apart from its events: drafts in the
 * conversation's stream would make every reader redraw everything. A draft is the whole block so
 * far, so dropping one in between loses nothing: a draft comes through at once when the last one
 * shown is `DRAFT_EVERY_MS` old, else the latest one waits until it is (and none is lost at the
 * end). `null`, when the block landed, comes through at once.
 */
export interface DraftCell {
  readonly offer: (draft: SessionDraft | null) => Effect.Effect<void>
  readonly changes: Stream.Stream<SessionDraft | null>
}

/** A cell whose delayed drafts are written by fibers of `scope`. */
export const makeDraftCell = (scope: Scope.Scope): Effect.Effect<DraftCell> =>
  Effect.gen(function* () {
    const ref = yield* SubscriptionRef.make<SessionDraft | null>(null)
    let shownAt = Number.NEGATIVE_INFINITY
    let latest: SessionDraft | null = null
    let later: Fiber.Fiber<void> | null = null

    const show = Effect.gen(function* () {
      shownAt = yield* Clock.currentTimeMillis
      later = null
      yield* SubscriptionRef.set(ref, latest)
    })

    const offer = (draft: SessionDraft | null) =>
      Effect.gen(function* () {
        latest = draft
        if (draft === null) {
          const waiting = later
          later = null
          if (waiting !== null) yield* Fiber.interrupt(waiting)
          return yield* SubscriptionRef.set(ref, null)
        }
        // One is already due: it shows the latest.
        if (later !== null) return
        const wait = shownAt + DRAFT_EVERY_MS - (yield* Clock.currentTimeMillis)
        if (wait <= 0) return yield* show
        later = yield* Effect.forkIn(Effect.andThen(Effect.sleep(wait), show), scope)
      })

    return { offer, changes: SubscriptionRef.changes(ref) }
  })
