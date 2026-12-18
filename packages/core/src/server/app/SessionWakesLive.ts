import {
  type Alarm,
  type DaiveEvent,
  EVENT_LIMITS,
  type EventCursor,
  eventFactsOf,
  eventMatches,
  type Session,
  type SessionSleep,
} from "@daive/sdk/contracts"
import { Clock, Effect, Layer, Stream } from "effect"
import { Alarms } from "../clock/index.ts"
import { EventKinds, Events } from "../events/index.ts"
import { afterCursor, alarmSinceOf, HeldSessions, JournalCursor } from "../sessions/index.ts"

/** The owner of the sleeps' alarms: `session/<session>/<sleep>`. */
const OWNER = "session"

/** The alarm of the sleep of `session`: its deadline, rung however late (`within: null`). */
const alarmOf = (session: string, sleep: SessionSleep): Alarm => ({
  id: `${OWNER}/${session}/${sleep.id}`,
  when: { _tag: "Once", at: sleep.deadline },
  late: { run: "once", within: null },
  since: alarmSinceOf(sleep),
})

/** The sleeps that listen to the events now: armed or asleep, on an event. */
const listening = (sessions: ReadonlyArray<Session>) =>
  sessions.flatMap((session) => {
    const sleep = session.sleep ?? null
    return sleep !== null &&
      sleep.until !== null &&
      (sleep.state === "armed" || sleep.state === "asleep")
      ? [{ session: session.id, sleep, until: sleep.until }]
      : []
  })

/**
 * Whether the event the sleep `match` waits for already happened since `from`: the latest kept,
 * of its name and what it is about, that passes its filter; never one Daive made happen.
 */
export const JournalCursorLive = Layer.effect(
  JournalCursor,
  Effect.gen(function* () {
    const events = yield* Events
    const kinds = yield* EventKinds
    return JournalCursor.of({
      happened: Effect.fn("app.JournalCursor.happened")(function* (match, from) {
        const kind = yield* kinds.find(match.name)
        if (kind === null) return null
        const view = yield* events.view({
          names: [match.name],
          ...(match.entity === null ? {} : { entity: match.entity }),
          limit: EVENT_LIMITS.page,
        })
        // Newest first: the latest that counts.
        const found = view.events.find(
          (event) =>
            event.scope?.byDaive !== true &&
            afterCursor(event.at, from) &&
            eventMatches(kind, match, event),
        )
        return found === undefined ? null : { at: found.at, facts: eventFactsOf(kind, found.data) }
      }),
    })
  }),
)

/**
 * What wakes Claude's sleeps, wired by the app, since the sessions know neither the clock nor the
 * events: the alarm of each sleep (`session/<session>/<sleep>`, its deadline, from when it fell
 * asleep), whose ring is `HeldSessions.wake`, a short write; and the journal, followed from the
 * oldest point a sleep listens from, each event that one waits for waking it (one seen twice wakes
 * nothing more). An event Daive made happen (`byDaive`) wakes nothing. A kind of event no longer
 * declared leaves the sleeps that wait for it `lost`: their deadline alone wakes them.
 */
export const SessionWakesLive = Layer.effectDiscard(
  Effect.gen(function* () {
    const sessions = yield* HeldSessions
    const alarms = yield* Alarms
    const events = yield* Events
    const kinds = yield* EventKinds

    yield* alarms.handle(OWNER, (ring) => {
      const [, session, sleep] = ring.alarm.split("/")
      if (session === undefined || sleep === undefined) return Effect.void
      return sessions.wake(session, sleep, {
        _tag: "Deadline",
        lateMs: ring.lateMs,
        why: ring.why,
      })
    })

    /** The alarm set for each session now, by its id. */
    const set = new Map<string, string>()
    const syncAlarms = (all: ReadonlyArray<Session>) =>
      Effect.gen(function* () {
        const wanted = new Map<string, Alarm>()
        for (const session of all) {
          const sleep = session.sleep ?? null
          if (sleep?.state === "asleep") wanted.set(session.id, alarmOf(session.id, sleep))
        }
        for (const [session, alarm] of [...set]) {
          if (wanted.get(session)?.id === alarm) continue
          yield* alarms.cancel(alarm)
          set.delete(session)
        }
        for (const [session, alarm] of wanted) {
          if (set.has(session)) continue
          yield* alarms.set(alarm)
          set.set(session, alarm.id)
        }
      })

    const now = yield* sessions.list
    // Set again before the clock opens (`ClockStart`): a deadline passed while Daive was off rings.
    yield* syncAlarms(now)
    yield* sessions.changes.pipe(Stream.runForEach(syncAlarms), Effect.forkScoped)

    /** What `event` wakes: each sleep that waits for it, from before it. */
    const wakeOn = (event: DaiveEvent) =>
      Effect.gen(function* () {
        if (event.scope?.byDaive === true) return
        const waiting = listening(yield* sessions.list).filter(
          (one) => one.until.name === event.name && afterCursor(event.at, one.sleep.from),
        )
        if (waiting.length === 0) return
        const kind = yield* kinds.find(event.name)
        if (kind === null) return
        for (const one of waiting) {
          if (!eventMatches(kind, one.until, event)) continue
          yield* sessions.wake(one.session, one.sleep.id, {
            _tag: "Event",
            id: event.id,
            name: event.name,
            at: event.at,
            facts: eventFactsOf(kind, event.data),
          })
        }
      })

    // From the oldest point a sleep listens from, or from now: what happened while Daive was off
    // wakes too. A sleep armed later checked what came before it (`JournalCursor`).
    const oldest = listening(now)
      .map((one) => one.sleep.from)
      .reduce<EventCursor | null>(
        (first, from) => (first === null || from.at < first.at ? from : first),
        null,
      )
    const from = oldest ?? { at: yield* Clock.currentTimeMillis, id: "" }
    yield* events.follow(from).pipe(
      Stream.runForEach((event) =>
        wakeOn(event).pipe(
          Effect.catchCause((cause) => Effect.logWarning("An event woke no sleep.", cause)),
        ),
      ),
      Effect.forkScoped,
    )

    // A kind of event no longer declared: only the deadline wakes what waits for it.
    yield* kinds.changes.pipe(
      Stream.runForEach((declared) =>
        Effect.gen(function* () {
          const names = new Set(declared.map((kind) => kind.name))
          for (const one of listening(yield* sessions.list)) {
            yield* sessions.loseSleep(one.session, one.sleep.id, !names.has(one.until.name))
          }
        }),
      ),
      Effect.forkScoped,
    )
  }),
)
