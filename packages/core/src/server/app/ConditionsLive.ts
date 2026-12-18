import { CORE_SOURCE, type Run, reachedOf, type Session } from "@daive/sdk/contracts"
import { Clock, Effect, Layer, Stream, SubscriptionRef } from "effect"
import {
  NotificationCenter,
  QUOTA_REACHED_KEY,
  QUOTA_REACHED_KIND,
  RUN_NOTICE_KIND,
  sessionNoticeKey,
  sessionNoticeKind,
} from "../notifications/index.ts"
import { RunStore, runNoticeKey } from "../runs/index.ts"
import { HeldSessions } from "../sessions/index.ts"

/** The sessions that wait for the person now: those with a request nobody answered. */
const waitingIn = (sessions: ReadonlyArray<Session>): ReadonlySet<string> =>
  new Set(sessions.filter((session) => session.pending.length > 0).map((session) => session.id))

/** The runs that wait for the person now: those whose notice said so. */
const runsWaitingIn = (runs: ReadonlyMap<string, Run>): ReadonlySet<string> =>
  new Set(
    [...runs.values()]
      .filter((run) => (run.status === "waiting" || run.status === "queued") && run.waitingForMe)
      .map((run) => run.id),
  )

/**
 * Unread ends with its condition: once a session no longer waits for the person (they answered,
 * its turn was stopped, it was closed), the notice that said it waits is read; so is a run's,
 * once the run no longer waits for them (answered, stopped, ended). What is told of it next (it
 * finished, it failed) is another notice, which stays unread. The notice that Claude's limit is
 * reached is read once the last turn that waited for it resumed or ended. The app wires it: sessions, runs
 * and notifications know nothing of each other.
 */
export const ConditionsLive = Layer.effectDiscard(
  Effect.gen(function* () {
    const sessions = yield* HeldSessions
    const center = yield* NotificationCenter
    const runs = yield* RunStore
    let waiting: ReadonlySet<string> = new Set()
    yield* Effect.forkScoped(
      Stream.runForEach(sessions.changes, (all) =>
        Effect.gen(function* () {
          const now = waitingIn(all)
          const stopped = [...waiting].filter((id) => !now.has(id))
          waiting = now
          if (stopped.length === 0) return
          // This reads the changes after they happened: a session that asked again since waits
          // on a new request, whose notice is not the one to read.
          const again = waitingIn(yield* sessions.list)
          yield* Effect.forEach(
            stopped.filter((id) => !again.has(id)),
            (id) =>
              center.conditionEnded({
                source: CORE_SOURCE,
                key: sessionNoticeKey(id),
                kind: sessionNoticeKind("waiting"),
              }),
            { discard: true },
          )
        }),
      ),
    )
    let limited = false
    yield* Effect.forkScoped(
      Stream.runForEach(sessions.changes, (all) =>
        Effect.gen(function* () {
          const now = reachedOf(all, yield* Clock.currentTimeMillis) !== null
          const ended = limited && !now
          limited = now
          if (!ended) return
          yield* center.conditionEnded({
            source: CORE_SOURCE,
            key: QUOTA_REACHED_KEY,
            kind: QUOTA_REACHED_KIND,
          })
        }),
      ),
    )
    let runsWaiting: ReadonlySet<string> = new Set()
    yield* Effect.forkScoped(
      Stream.runForEach(SubscriptionRef.changes(runs.runs), (all) =>
        Effect.gen(function* () {
          const now = runsWaitingIn(all)
          const stopped = [...runsWaiting].filter((id) => !now.has(id))
          runsWaiting = now
          yield* Effect.forEach(
            stopped,
            (id) =>
              center.conditionEnded({
                source: CORE_SOURCE,
                key: runNoticeKey(id),
                kind: RUN_NOTICE_KIND.waiting,
              }),
            { discard: true },
          )
        }),
      ),
    )
  }),
)
