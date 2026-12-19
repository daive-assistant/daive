import {
  type Alarm,
  type DaiveEvent,
  EVENT_LIMITS,
  type EventCursor,
  type EventMatch,
  eventFactsOf,
  eventMatches,
  type QueuedMessage,
  type SendWhen,
  type Session,
  type SessionSleep,
} from "@daive/sdk/contracts"
import { Clock, Effect, Layer, Stream } from "effect"
import { Alarms } from "../clock/index.ts"
import { EventKinds, Events } from "../events/index.ts"
import {
  afterCursor,
  alarmSinceOf,
  HeldSessions,
  JournalCursor,
  listeningMessages,
} from "../sessions/index.ts"

/** The owner of the sleeps' alarms: `session/<session>/<sleep>`. */
const OWNER = "session"

/** The owner of the alarms of the messages sent "when": `message/<session>/<message>`. */
const MESSAGES = "message"

/** The alarm of a message of `session` sent "when": its deadline, from when it was queued. */
const messageAlarmOf = (session: string, message: QueuedMessage, when: SendWhen): Alarm => ({
  id: `${MESSAGES}/${session}/${message.id}`,
  when: { _tag: "Once", at: when.deadline },
  late: { run: "once", within: null },
  since: Math.min(message.at, when.deadline - 1),
})

/** What waits for an event: a sleep (`sleep`) or a message sent "when" (`message`). */
type Listener =
  | {
      readonly _tag: "sleep"
      readonly session: string
      readonly id: string
      readonly from: EventCursor
      readonly until: EventMatch
    }
  | {
      readonly _tag: "message"
      readonly session: string
      readonly id: string
      readonly from: EventCursor
      readonly until: EventMatch
    }

/** What listens to the events now: the sleeps armed or asleep on one, the messages waiting on one. */
const listenersOf = (sessions: ReadonlyArray<Session>): ReadonlyArray<Listener> =>
  sessions.flatMap((session) => [
    ...listening([session]).map(
      (one): Listener => ({
        _tag: "sleep",
        session: one.session,
        id: one.sleep.id,
        from: one.sleep.from,
        until: one.until,
      }),
    ),
    ...listeningMessages(session.queued).flatMap(
      (message): ReadonlyArray<Listener> =>
        message.when.until === null
          ? []
          : [
              {
                _tag: "message",
                session: session.id,
                id: message.id,
                from: message.when.from,
                until: message.when.until,
              },
            ],
    ),
  ])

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
 * What wakes Claude's sleeps and sends my messages sent "when", wired by the app, since the
 * sessions know neither the clock nor the events: the alarm of each sleep
 * (`session/<session>/<sleep>`, its deadline, from when it fell asleep), whose ring is
 * `HeldSessions.wake`, and of each such message (`message/<session>/<message>`, its deadline, from
 * when it was queued), whose ring is `HeldSessions.release`: short writes, both; and the journal,
 * followed from the oldest point one of them listens from, each event one waits for waking it or
 * sending it (one seen twice does nothing more). An event Daive made happen (`byDaive`) does
 * nothing. A kind of event no longer declared leaves the sleeps that wait for it `lost`: their
 * deadline alone wakes them.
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

    yield* alarms.handle(MESSAGES, (ring) => {
      const [, session, message] = ring.alarm.split("/")
      if (session === undefined || message === undefined) return Effect.void
      return sessions.release(session, message, {
        _tag: "Deadline",
        lateMs: ring.lateMs,
        why: ring.why,
      })
    })

    /** The alarms set now, by their id: one per sleep asleep, one per message waiting. */
    const set = new Set<string>()
    const syncAlarms = (all: ReadonlyArray<Session>) =>
      Effect.gen(function* () {
        const wanted = new Map<string, Alarm>()
        for (const session of all) {
          const sleep = session.sleep ?? null
          if (sleep?.state === "asleep") {
            const alarm = alarmOf(session.id, sleep)
            wanted.set(alarm.id, alarm)
          }
          for (const message of listeningMessages(session.queued)) {
            const alarm = messageAlarmOf(session.id, message, message.when)
            wanted.set(alarm.id, alarm)
          }
        }
        for (const alarm of [...set]) {
          if (wanted.has(alarm)) continue
          yield* alarms.cancel(alarm)
          set.delete(alarm)
        }
        for (const [id, alarm] of wanted) {
          if (set.has(id)) continue
          yield* alarms.set(alarm)
          set.add(id)
        }
      })

    const now = yield* sessions.list
    // Set again before the clock opens (`ClockStart`): a deadline passed while Daive was off rings.
    yield* syncAlarms(now)
    yield* sessions.changes.pipe(Stream.runForEach(syncAlarms), Effect.forkScoped)

    /** What `event` wakes or sends: each sleep and message that waits for it, from before it. */
    const wakeOn = (event: DaiveEvent) =>
      Effect.gen(function* () {
        if (event.scope?.byDaive === true) return
        const waiting = listenersOf(yield* sessions.list).filter(
          (one) => one.until.name === event.name && afterCursor(event.at, one.from),
        )
        if (waiting.length === 0) return
        const kind = yield* kinds.find(event.name)
        if (kind === null) return
        for (const one of waiting) {
          if (!eventMatches(kind, one.until, event)) continue
          const wake = {
            _tag: "Event",
            id: event.id,
            name: event.name,
            at: event.at,
            facts: eventFactsOf(kind, event.data),
          } as const
          yield* one._tag === "sleep"
            ? sessions.wake(one.session, one.id, wake)
            : sessions.release(one.session, one.id, wake)
        }
      })

    // From the oldest point a sleep or a message listens from, or from now: what happened while
    // Daive was off wakes too. A sleep armed later checked what came before it (`JournalCursor`);
    // a message queued later listens from then.
    const oldest = listenersOf(now)
      .map((one) => one.from)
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
