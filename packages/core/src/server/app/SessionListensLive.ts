import {
  type DaiveEvent,
  deliveryOf,
  EVENT_LIMITS,
  type EventCursor,
  eventInputsOf,
  eventLetterOf,
  type HeardEvent,
  isEnded,
  isSleeping,
  type LabelledRef,
  type LetterOffer,
  listenMatches,
  parseSubjectKey,
  renderTemplate,
  type Session,
  type SessionListen,
  type Subject,
  subjectKey,
  type Text,
} from "@daive/sdk/contracts"
import { Clock, Effect, Fiber, Layer, Option, Semaphore, Stream, SubscriptionRef } from "effect"
import { LocalZone } from "../clock/index.ts"
import { EventKinds, Events } from "../events/index.ts"
import { RunStore } from "../runs/index.ts"
import {
  HeldSessions,
  OfferApprovals,
  type OfferedInLetter,
  SessionInbox,
  SessionSubagents,
  SessionTasks,
} from "../sessions/index.ts"

/** How long the events of a session are let gather before their letter is posted. */
export const LETTER_AFTER_MS = 2_000

/** The sender of the events' letters, and the key of one: `events:<session>#<n>`. */
const SENDER = "events"
const keyOf = (session: string, seq: number) => `${SENDER}:${session}#${seq}`

/** Whether `event` comes after `cursor`: later, or at the same moment and another one. */
const afterCursor = (event: DaiveEvent, cursor: EventCursor): boolean =>
  event.at > cursor.at || (event.at === cursor.at && event.id !== cursor.id)

/** The later of two cursors. */
const laterOf = (a: EventCursor | null, b: EventCursor): EventCursor =>
  a === null || b.at > a.at || (b.at === a.at && b.id > a.id) ? b : a

/** An event heard by a session, as its letter will tell it. */
interface Heard {
  readonly event: HeardEvent
  readonly cursor: EventCursor
  /** A value of trust `outside` went into its text. */
  readonly outside: boolean
  /** The listen it passed: the agent it offers, if any. */
  readonly listen: SessionListen
  /** What an offer that starts alone for it uses up: `<listen id>@<target kind>:<id>`. */
  readonly use: string
  /** The label of its kind. */
  readonly label: Text
}

/** The letter of some heard events, and what it offers. */
interface Written {
  readonly text: string
  readonly outside: boolean
  readonly offers: ReadonlyArray<OfferedInLetter>
}

/** A label as a letter's attribute says it: a literal as written, else the key. */
const labelText = (label: Text, key: string): string => ("literal" in label ? label.literal : key)

/** What one session that listens holds. */
interface Listening {
  readonly listens: ReadonlyArray<SessionListen>
  /** Its run's targets, read once. */
  readonly targets: ReadonlyArray<LabelledRef>
  /** What it heard and has not told, by `<listen>|<target>|<name>`: the latest of each. */
  readonly heard: Map<string, Heard>
  /** The letter posted now: its key, the events it tells, whether it leaves alone. */
  posted: {
    readonly key: string
    readonly written: Written
    readonly alone: boolean
  } | null
  /** Each letter posted, by key, until it left: the events it told. */
  readonly letters: Map<string, ReadonlyArray<Heard>>
  seq: number
  /** The wait before its letter is posted, while events gather. */
  gathering: Fiber.Fiber<void> | null
  /**
   * The names it listens to that nobody declared when it was followed (a plugin not loaded yet):
   * the journal is read for them once they are.
   */
  readonly undeclared: Set<string>
}

/**
 * What a session hears of the events while it is active (`SessionSpec.listens`, the subscriptions
 * of the agent its run launched): an event about one of its run's targets, not Daive's own and not
 * from the session itself, that passes a listen (`listenMatches`), becomes a line of its `events`
 * letter (`eventLetterOf`), the listen's `say` rendered on it (`eventInputsOf`). The events gather
 * for 2 s; the letter keeps the latest of each listen, target and name, posted through
 * `SessionInbox`, in place of the one before, `outside` when a value of trust `outside` went in.
 * Whether it opens a turn of its own or waits for my next message is `deliveryOf`, looked at again
 * whenever the session, its run or its tasks change: never while its run is under way or a
 * subagent of Daive works in it. A listen that offers an agent the session is offered (and Claude
 * Code does not shadow) puts it in the letter (`<offer>`): `alone` when I let it start alone
 * (`OfferApprovals`) and it has not for that target since my last message (`Session.aloneUsed`),
 * else `ask`; written again when my yes, the session or what it used up changes. Once it left (`SessionInbox.sent`), the session's cursor moves past
 * its events (`HeldSessions.listened`): after a restart, what came after the cursor is read again
 * from the journal and posted again (once its kind is declared, if that comes later), so a letter
 * may be told twice, never lost. A dry run's
 * session hears nothing.
 */
export const SessionListensLive = Layer.effectDiscard(
  Effect.gen(function* () {
    const sessions = yield* HeldSessions
    const inbox = yield* SessionInbox
    const events = yield* Events
    const kinds = yield* EventKinds
    const runs = yield* RunStore
    const tasks = yield* SessionTasks
    const subagents = yield* SessionSubagents
    const zone = yield* LocalZone
    const approvals = yield* OfferApprovals
    const scope = yield* Effect.scope
    const one = yield* Semaphore.make(1)
    const held = new Map<string, Listening>()
    /** The sessions looked at that listen to nothing: never looked at again. */
    const deaf = new Set<string>()

    /** Where `session` stopped: its cursor, else when it was opened. */
    const cursorOf = (session: Session): EventCursor =>
      session.listenedTo ?? { at: session.createdAt, id: "" }

    /** The targets of the run of `session`, read once. */
    const targetsOf = (session: Session) =>
      Effect.gen(function* () {
        if (session.run === null) return []
        const run = (yield* SubscriptionRef.get(runs.runs)).get(session.run)
        return run === undefined ? [] : Object.values(run.targets).flat()
      })

    /** Whether a subagent of Daive works in `session`: one of its keys has a task not ended. */
    const subagentWorking = (session: Session) =>
      Effect.gen(function* () {
        const all = (yield* SubscriptionRef.get(tasks.all)).get(session.id)?.tasks ?? []
        const working = all.filter(
          (task) =>
            task.kind === "agent" &&
            task.detail !== null &&
            (task.state === "working" || task.state === "paused"),
        )
        if (working.length === 0) return false
        const opened = yield* sessions.opened(session.id).pipe(Effect.option)
        if (Option.isNone(opened)) return false
        const keys = new Set(
          (yield* subagents.offered(opened.value.session, opened.value.spec)).map((it) => it.key),
        )
        return working.some((task) => task.detail !== null && keys.has(task.detail))
      })

    /** Whether the letter of `session` may open a turn of its own now. */
    const aloneNow = (session: Session) =>
      Effect.gen(function* () {
        const run =
          session.run === null
            ? undefined
            : (yield* SubscriptionRef.get(runs.runs)).get(session.run)
        return (
          deliveryOf({
            behind: session.grant.behind,
            session,
            wakesInARow: session.wakesInARow ?? 0,
            asleep: isSleeping(session.sleep ?? null),
            runEnded: session.run === null ? null : run === undefined || isEnded(run.status),
            subagentWorking: yield* subagentWorking(session),
            now: yield* Clock.currentTimeMillis,
          }) === "alone"
        )
      })

    /**
     * What the events `heard` of the session `id` offer, one per agent: those the session is offered
     * and Claude Code does not shadow; `alone` while I let one of its listens start it alone and it
     * did not for that event's target since my last message.
     */
    const offersOf = (id: string, heard: ReadonlyArray<Heard>) =>
      Effect.gen(function* () {
        const offering = heard.filter((it) => it.listen.offer !== null)
        if (offering.length === 0) return []
        const opened = yield* sessions.opened(id).pipe(Effect.option)
        if (Option.isNone(opened)) return []
        const { session, spec, shadowed } = opened.value
        const listener: Subject | null =
          spec.action === undefined ? null : parseSubjectKey(spec.action)
        const offered = yield* subagents.offered(session, spec)
        const used = new Set(session.aloneUsed ?? [])
        const byKey = new Map<string, { label: string; heard: Array<Heard> }>()
        for (const it of offering) {
          const offer = it.listen.offer
          if (offer === null) continue
          const info = offered.find((one) => subjectKey(one.subject) === subjectKey(offer))
          if (info === undefined || shadowed.has(info.key)) continue
          const at = byKey.get(info.key)
          if (at === undefined) {
            byKey.set(info.key, { label: labelText(info.label, info.key), heard: [it] })
          } else at.heard.push(it)
        }
        const offers: Array<OfferedInLetter & { readonly label: string }> = []
        for (const [key, { label, heard: them }] of byKey) {
          const uses: Array<string> = []
          let usedUp = false
          for (const it of them) {
            const standing =
              listener === null ? "ask" : (yield* approvals.standing(listener, it.listen)).standing
            if (standing !== "alone") continue
            if (used.has(it.use)) usedUp = true
            else if (!uses.includes(it.use)) uses.push(it.use)
          }
          const last = them[them.length - 1]
          if (last === undefined) continue
          const start = uses.length > 0 ? "alone" : "ask"
          offers.push({
            key,
            label,
            start,
            uses,
            because: {
              event: last.event.id,
              name: last.event.name,
              target: last.event.target,
              at: last.event.at,
            },
            event: last.label,
            aloneUsed: start === "ask" && usedUp,
          })
        }
        return offers
      })

    /** The letter of `heard`, the events of the session `id`, with what it offers now. */
    const writtenOf = (id: string, heard: ReadonlyArray<Heard>) =>
      Effect.gen(function* () {
        const offers = yield* offersOf(id, heard)
        const text = eventLetterOf(
          heard.map((it) => it.event),
          offers.map(({ key, label, start }): LetterOffer => ({ key, label, start })),
          0,
        )
        const written: Written = {
          text,
          outside: heard.some((it) => it.outside),
          offers: offers.map(({ label: _label, ...offer }) => offer),
        }
        return written
      })

    /** Posts the letter of what `id` heard, in place of the one before; `alone` as it stands now. */
    const post = (id: string) =>
      Effect.gen(function* () {
        const listening = held.get(id)
        if (listening === undefined) return
        listening.gathering = null
        const heard = [...listening.heard.values()].toSorted((a, b) => a.event.at - b.event.at)
        if (heard.length === 0) return
        const session = yield* sessions.get(id).pipe(Effect.option)
        if (Option.isNone(session)) return
        listening.seq += 1
        const key = keyOf(id, listening.seq)
        const written = yield* writtenOf(id, heard)
        const alone = yield* aloneNow(session.value)
        listening.posted = { key, written, alone }
        listening.letters.set(key, heard)
        yield* inbox.post(id, { key, ...written, alone })
      })

    /** Gathers what `id` hears for a moment, then posts its letter. */
    const gather = (id: string, listening: Listening) =>
      Effect.gen(function* () {
        if (listening.gathering !== null) return
        listening.gathering = yield* Effect.forkIn(
          Effect.sleep(LETTER_AFTER_MS).pipe(
            Effect.andThen(one.withPermits(1)(post(id))),
            Effect.catchCause((cause) =>
              Effect.logWarning("A letter of the events was not posted.", cause),
            ),
          ),
          scope,
        )
      })

    /** What `event` tells the session `id`, listening with `listening`: once per listen it passes. */
    const hear = (id: string, session: Session, listening: Listening, event: DaiveEvent) =>
      Effect.gen(function* () {
        if (!afterCursor(event, cursorOf(session))) return false
        const kind = yield* kinds.find(event.name)
        if (kind === null) return false
        let heardOne = false
        for (const listen of listening.listens) {
          if (listen.on !== event.name) continue
          const target = listenMatches(listen, listening.targets, kind, event, id)
          if (target === null) continue
          const inputs = eventInputsOf(kind, event, target.label, yield* zone.now)
          listening.heard.set(`${listen.id}|${target.kind}:${target.id}|${event.name}`, {
            listen,
            use: `${listen.id}@${target.kind}:${target.id}`,
            label: kind.label,
            event: {
              id: event.id,
              name: event.name,
              listen: listen.id,
              target: target.label,
              at: event.at,
              text: renderTemplate(listen.say, inputs).text,
            },
            cursor: { at: event.at, id: event.id },
            outside: inputs.some((input) => input.trust === "outside"),
          })
          heardOne = true
        }
        return heardOne
      })

    /** What `session` missed of the events `names` since its cursor, read from the journal. */
    const hearPast = (session: Session, listening: Listening, names: ReadonlyArray<string>) =>
      Effect.gen(function* () {
        const past = yield* events.view({ names: [...names], limit: EVENT_LIMITS.page })
        let any = false
        for (const event of past.events.toReversed()) {
          if (yield* hear(session.id, session, listening, event)) any = true
        }
        if (any) yield* gather(session.id, listening)
      })

    /** Starts listening for the session `session`, once: what it missed since its cursor is heard. */
    const follow = (session: Session) =>
      Effect.gen(function* () {
        if (held.has(session.id) || deaf.has(session.id)) return
        const opened = yield* sessions.opened(session.id).pipe(Effect.option)
        if (Option.isNone(opened)) return
        const listens = session.grant.shadow === true ? [] : (opened.value.spec.listens ?? [])
        if (listens.length === 0) {
          deaf.add(session.id)
          return
        }
        const names = [...new Set(listens.map((listen) => listen.on))]
        const undeclared = new Set<string>()
        for (const name of names) if ((yield* kinds.find(name)) === null) undeclared.add(name)
        const listening: Listening = {
          listens,
          targets: yield* targetsOf(session),
          heard: new Map(),
          posted: null,
          letters: new Map(),
          seq: 0,
          gathering: null,
          undeclared,
        }
        held.set(session.id, listening)
        // What happened since its cursor, while Daive was off or before it was looked at.
        yield* hearPast(session, listening, names)
      })

    /** Kinds declared since: each session that listens to one of them reads what it missed of it. */
    const declared = (all: ReadonlyArray<{ readonly name: string }>) =>
      Effect.gen(function* () {
        const names = new Set(all.map((kind) => kind.name))
        for (const [id, listening] of held) {
          const now = [...listening.undeclared].filter((name) => names.has(name))
          if (now.length === 0) continue
          for (const name of now) listening.undeclared.delete(name)
          const session = yield* sessions.get(id).pipe(Effect.option)
          if (Option.isSome(session)) yield* hearPast(session.value, listening, now)
        }
      })

    /** Forgets the session `id`: it is no longer held. Its letter goes with it. */
    const forget = (id: string) =>
      Effect.gen(function* () {
        const listening = held.get(id)
        held.delete(id)
        if (listening?.gathering != null) yield* Fiber.interrupt(listening.gathering)
      })

    /** What `event` tells each session that listens. */
    const onEvent = (event: DaiveEvent) =>
      Effect.gen(function* () {
        if (event.scope?.byDaive === true || event.entity === undefined) return
        for (const [id, listening] of held) {
          if (!listening.listens.some((listen) => listen.on === event.name)) continue
          const session = yield* sessions.get(id).pipe(Effect.option)
          if (Option.isNone(session)) continue
          if (yield* hear(id, session.value, listening, event)) yield* gather(id, listening)
        }
      })

    /** The letter `key` of `id` left: the cursor moves past its events, and what came since waits. */
    const left = (id: string, key: string) =>
      Effect.gen(function* () {
        const listening = held.get(id)
        if (listening === undefined) return
        const told = listening.letters.get(key)
        if (told === undefined) return
        listening.letters.delete(key)
        if (listening.posted?.key === key) listening.posted = null
        let cursor: EventCursor | null = null
        for (const it of told) {
          cursor = laterOf(cursor, it.cursor)
          const at = [...listening.heard.entries()].find(
            ([, heard]) => heard.event.id === it.event.id,
          )
          if (at !== undefined) listening.heard.delete(at[0])
        }
        if (cursor !== null) yield* sessions.listened(id, cursor)
        if (listening.heard.size > 0) yield* gather(id, listening)
      })

    /** The sessions held now: those that listen are followed, those gone forgotten. */
    const sync = (all: ReadonlyArray<Session>) =>
      Effect.gen(function* () {
        const now = new Set(all.map((session) => session.id))
        for (const id of [...held.keys()]) if (!now.has(id)) yield* forget(id)
        for (const id of [...deaf]) if (!now.has(id)) deaf.delete(id)
        for (const session of all) yield* follow(session)
      })

    /**
     * Posts again each letter whose way of leaving changed (alone or with my next message), or what
     * it offers (my yes, what the session used up since my last message).
     */
    const redeliver = Effect.gen(function* () {
      for (const [id, listening] of held) {
        const posted = listening.posted
        if (posted === null) continue
        const heard = listening.letters.get(posted.key)
        if (heard === undefined) continue
        const session = yield* sessions.get(id).pipe(Effect.option)
        if (Option.isNone(session)) continue
        const alone = yield* aloneNow(session.value)
        const written = yield* writtenOf(id, heard)
        if (alone === posted.alone && written.text === posted.written.text) continue
        listening.posted = { ...posted, written, alone }
        yield* inbox.post(id, { key: posted.key, ...written, alone })
      }
    })

    const guarded = <A, E>(what: string, effect: Effect.Effect<A, E>) =>
      one
        .withPermits(1)(effect)
        .pipe(Effect.catchCause((cause) => Effect.logWarning(what, cause)))

    // Subscribed before the sessions are looked at: what happens meanwhile is heard, once.
    const now = yield* Clock.currentTimeMillis
    yield* events.follow({ at: now, id: "" }).pipe(
      Stream.runForEach((event) => guarded("An event reached no session.", onEvent(event))),
      Effect.forkScoped,
    )
    yield* inbox.sent.pipe(
      Stream.filter(({ key }) => key.startsWith(`${SENDER}:`)),
      Stream.runForEach(({ session, key }) =>
        guarded("A letter of the events was not marked as told.", left(session, key)),
      ),
      Effect.forkScoped,
    )
    yield* sessions.changes.pipe(
      Stream.runForEach((all) =>
        guarded("The sessions that listen were not read.", Effect.andThen(sync(all), redeliver)),
      ),
      Effect.forkScoped,
    )
    // A kind declared after a session was followed (a plugin loaded later): what it missed of it.
    yield* kinds.changes.pipe(
      Stream.runForEach((all) =>
        guarded("The events of a kind declared late were not read.", declared(all)),
      ),
      Effect.forkScoped,
    )
    // What else changes the way a letter leaves: the end of a run, a subagent that ends.
    const ofRuns = SubscriptionRef.changes(runs.runs).pipe(
      Stream.map((all) =>
        [...held.keys()]
          .map((id) => {
            const run = [...all.values()].find((one) => one.sessions.includes(id))
            return `${id}:${run?.status ?? ""}`
          })
          .join(" "),
      ),
      Stream.changes,
    )
    const ofTasks = SubscriptionRef.changes(tasks.all).pipe(
      Stream.map((all) =>
        [...held.keys()]
          .map(
            (id) =>
              `${id}:${(all.get(id)?.tasks ?? []).map((task) => `${task.id}=${task.state}`).join(",")}`,
          )
          .join(" "),
      ),
      Stream.changes,
    )
    // My yes to an offer starting alone, or my taking it back: at once, even for an open session.
    yield* Stream.merge(Stream.merge(ofRuns, ofTasks), approvals.changes).pipe(
      Stream.runForEach(() => guarded("A letter of the events was not posted again.", redeliver)),
      Effect.forkScoped,
    )
  }),
)
