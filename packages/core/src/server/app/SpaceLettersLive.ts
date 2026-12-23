import { type DaiveEvent, deliveryOf, eventInputsOf, eventLetterOf } from "@daive/sdk/contracts"
import { Clock, Effect, Layer, Option, Stream } from "effect"
import { EventKinds, Events } from "../events/index.ts"
import { HeldSessions, SessionInbox } from "../sessions/index.ts"
import { Spaces } from "../spaces/index.ts"

/** How long the news of a space gathers before its letter is posted. */
const GATHER = "5 seconds"
/** The news a letter carries at most, the latest: the others are counted. */
const HELD = 50

/** The moments of a run Buddy did not launch it hears about: the others are its own reports. */
const isNews = (event: DaiveEvent) =>
  event.name.startsWith("core.space.") || !event.name.startsWith("core.")

/**
 * What happens to the targets of a space, told to its Buddy as an `events` letter: before my next
 * message, or in a turn of its own when I let news wake it (`Space.awake`) and the session may be
 * woken (`deliveryOf`). References and states only (`eventInputsOf` fences any other text), and
 * nothing about what Daive did itself: a run Buddy launched tells its end on its own.
 */
export const SpaceLettersLive = Layer.effectDiscard(
  Effect.gen(function* () {
    const spaces = yield* Spaces
    const events = yield* Events
    const kinds = yield* EventKinds
    const sessions = yield* HeldSessions
    const inbox = yield* SessionInbox
    /** What each Buddy has not read yet, by session. */
    const owed = new Map<string, { events: Array<DaiveEvent>; seq: number }>()

    const post = (session: string, awake: boolean) =>
      Effect.gen(function* () {
        const mine = owed.get(session)
        const held = Option.getOrUndefined(yield* Effect.option(sessions.get(session)))
        if (mine === undefined || held === undefined) return
        mine.seq += 1
        const heard = []
        let outside = false
        for (const event of mine.events) {
          const kind = yield* kinds.find(event.name)
          if (kind === null) continue
          const label = labelOf(event)
          const inputs = eventInputsOf(kind, event, label, "UTC")
          outside ||= inputs.some((input) => input.trust === "outside")
          const said = inputs
            .filter(({ name, trust, value }) => value !== null && trust === "own" && name !== "at")
            .map(({ name, value }) => `${name}: ${String(value)}`)
          heard.push({
            id: event.id,
            name: event.name,
            listen: "space",
            target: label,
            at: event.at,
            text: said.join("\n"),
          })
        }
        if (heard.length === 0) return
        const alone =
          awake &&
          deliveryOf({
            behind: held.grant.behind,
            session: held,
            wakesInARow: held.wakesInARow ?? 0,
            asleep: (held.sleep ?? null) !== null,
            runEnded: null,
            subagentWorking: false,
            now: yield* Clock.currentTimeMillis,
          }) === "alone"
        yield* inbox.post(session, {
          key: `events:${session}:${mine.seq}`,
          text: eventLetterOf(heard, [], 0),
          outside,
          alone,
        })
      })

    yield* events.follow({ at: yield* Clock.currentTimeMillis, id: "" }).pipe(
      Stream.filter((event) => isNews(event) && event.scope?.byDaive !== true),
      Stream.groupedWithin(HELD, GATHER),
      Stream.runForEach((some) =>
        Effect.gen(function* () {
          for (const one of yield* spaces.hearing(some)) {
            const mine = owed.get(one.buddy) ?? { events: [], seq: 0 }
            mine.events = [...mine.events, ...one.events].slice(-HELD)
            owed.set(one.buddy, mine)
            yield* post(one.buddy, one.awake)
          }
        }).pipe(
          Effect.catchCause((cause) =>
            Effect.logWarning("The news of a space was not told to its Buddy.", cause),
          ),
        ),
      ),
      Effect.forkScoped,
    )

    // Read: the next letter starts empty.
    yield* inbox.sent.pipe(
      Stream.filter(({ key }) => key.startsWith("events:")),
      Stream.runForEach(({ session, key }) =>
        Effect.sync(() => {
          const mine = owed.get(session)
          if (mine !== undefined && key === `events:${session}:${mine.seq}`) mine.events = []
        }),
      ),
      Effect.forkScoped,
    )
  }),
)

/** What the event happened to, as it was labelled then. */
const labelOf = (event: DaiveEvent): string => {
  const { target } = event.data
  return typeof target === "object" &&
    target !== null &&
    "label" in target &&
    typeof target.label === "string"
    ? target.label
    : (event.entity?.id ?? "")
}
