import { CORE_SOURCE, type Session } from "@daive/sdk/contracts"
import { Sessions } from "@daive/sdk/server"
import { Effect, Layer, Stream } from "effect"
import { NotificationCenter, sessionNoticeKey, sessionNoticeKind } from "../notifications/index.ts"

/** The sessions that wait for the person now: those with a request nobody answered. */
const waitingIn = (sessions: ReadonlyArray<Session>): ReadonlySet<string> =>
  new Set(sessions.filter((session) => session.pending.length > 0).map((session) => session.id))

/**
 * Unread ends with its condition: once a session no longer waits for the person (they answered,
 * its turn was stopped, it was closed), the notice that said it waits is read. What is told of it
 * next (it finished, it failed) is another notice, which stays unread. The app wires it: sessions
 * and notifications know nothing of each other.
 */
export const ConditionsLive = Layer.effectDiscard(
  Effect.gen(function* () {
    const sessions = yield* Sessions
    const center = yield* NotificationCenter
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
  }),
)
