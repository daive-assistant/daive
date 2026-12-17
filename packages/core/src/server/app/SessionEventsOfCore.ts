import {
  CORE_EVENTS_OWNER,
  type EventScope,
  type Session,
  type SessionEntry,
} from "@daive/sdk/contracts"
import { Sessions } from "@daive/sdk/server"
import { Effect, Layer, Option, Stream } from "effect"
import { Events } from "../events/index.ts"
import { RunStore } from "../runs/index.ts"
import { type SessionCoreEvent, sessionEventOf, sessionStatusEventsOf } from "../sessions/index.ts"

/** The calls not yet answered whose tool is kept, to name it in their answer. */
const CALLS_HELD = 2_000

type Change =
  | { readonly _tag: "Entry"; readonly session: string; readonly entry: SessionEntry }
  | { readonly _tag: "List"; readonly sessions: ReadonlyArray<Session> }

/**
 * What happens in the sessions, as the core's events (`core.session.*`): from what `Sessions`
 * publishes, its conversations' entries and its list, read in one stream so that they keep their
 * order. An entry rebuilt from a transcript is not news, nor is a session there when Daive
 * started. Each is scoped to its session and, when a run opened it, to that run as the run's own
 * events are (`RunStore.scopeOf`: its root, the chain it is part of). The app wires it: the
 * sessions know nothing of the events nor of the runs.
 */
export const SessionEventsOfCore = Layer.effectDiscard(
  Effect.gen(function* () {
    const sessions = yield* Sessions
    const events = yield* Events
    const store = yield* RunStore

    /** The scope of an event of `session`, opened by the run `run` when it is not `null`. */
    const scopeOf = (session: string, run: string | null) =>
      Effect.map(
        run === null ? Effect.succeed(null) : store.scopeOf(run),
        (ofRun): EventScope => ({ ...(ofRun ?? {}), session }),
      )

    const record = (session: Session | string, happened: ReadonlyArray<SessionCoreEvent>) =>
      Effect.gen(function* () {
        if (happened.length === 0) return
        const found =
          typeof session === "string"
            ? Option.getOrNull(yield* Effect.option(sessions.get(session)))
            : session
        const id = typeof session === "string" ? session : session.id
        const scope = yield* scopeOf(id, found?.run ?? null)
        for (const one of happened) {
          yield* events
            .dispatch({
              name: one.name,
              data: one.data,
              source: { owner: CORE_EVENTS_OWNER, session: id, href: `/sessions/${id}` },
              // What Claude read from outside marks what it does after.
              trust: found?.readOutside === true ? "outside" : "own",
              scope,
            })
            .pipe(
              // References and counts only, never refused for their size: a refusal is a bug of
              // the core's kinds, said loud.
              Effect.catch((refused) =>
                Effect.logError(`The core's event ${one.name} of a session was refused`, refused),
              ),
            )
        }
      })

    const tools = new Map<string, string>()
    let known: ReadonlyMap<string, Session> | null = null

    const onChange = (change: Change) =>
      Effect.gen(function* () {
        if (change._tag === "Entry") {
          const { session, entry } = change
          if (entry.rebuilt === true) return
          const { event } = entry
          if (event._tag === "ToolUse") {
            tools.set(event.id, event.tool)
            if (tools.size > CALLS_HELD) tools.delete(tools.keys().next().value as string)
          }
          const one = sessionEventOf(session, event, (id) => tools.get(id))
          if (event._tag === "ToolResult") tools.delete(event.id)
          if (one !== null) yield* record(session, [one])
          return
        }
        const now = new Map(change.sessions.map((session) => [session.id, session]))
        const before = known
        known = now
        // What was there when Daive started is not news.
        if (before === null) return
        for (const [id, session] of now) {
          yield* record(session, sessionStatusEventsOf(before.get(id), session))
        }
        for (const [id, session] of before) {
          if (!now.has(id)) yield* record(session, sessionStatusEventsOf(session, undefined))
        }
      })

    yield* Stream.merge(
      Stream.map(
        sessions.events,
        ({ sessionId, entry }): Change => ({ _tag: "Entry", session: sessionId, entry }),
      ),
      Stream.map(sessions.changes, (list): Change => ({ _tag: "List", sessions: list })),
    ).pipe(Stream.runForEach(onChange), Effect.forkScoped)
  }),
)
