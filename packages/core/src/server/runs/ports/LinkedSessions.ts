import type { Refused, Session, SessionEntry, SessionSpec } from "@daive/sdk/contracts"
import type { OwnSession, SessionTool } from "@daive/sdk/server"
import { Context, type Effect, type Scope, type Stream } from "effect"

/**
 * The port through which the runs reach the sessions they open and follow: what the launcher, the
 * runs' reads, a step's closing and a stop need of the sessions Daive holds, and nothing else. Its
 * adapter is in `app/` (`LinkedSessionsLive`), which wires it on the core's `HeldSessions`.
 */
export class LinkedSessions extends Context.Service<
  LinkedSessions,
  {
    /** The sessions held, now. */
    readonly list: Effect.Effect<ReadonlyArray<Session>>
    /** The sessions held, at once and then on every change. */
    readonly changes: Stream.Stream<ReadonlyArray<Session>>
    /** The session `id`, if it is held. */
    readonly get: (id: string) => Effect.Effect<Session, Refused>
    /** Holds a new session for a run, as the launcher describes it whole. */
    readonly create: (spec: SessionSpec) => Effect.Effect<Session, Refused>
    /** Every event of every session, from now on. */
    readonly events: Stream.Stream<{ readonly sessionId: string; readonly entry: SessionEntry }>
    /** Ends the turn under way of the session `id`; the session stays. */
    readonly interrupt: (id: string) => Effect.Effect<void, Refused>
    /**
     * Ends the turn under way of the session `id`, and closes its process if tasks still live in
     * it, stopped by me; the session stays. A run's Stop and Pause.
     */
    readonly halt: (id: string) => Effect.Effect<void, Refused>
    /** Stops holding the session `id`; a worktree Daive owns for it is kept or removed. */
    readonly close: (id: string, worktree: "keep" | "remove") => Effect.Effect<void, Refused>
    /** The session `id` as the kind of its run holds it (`RunScope.openSession`). */
    readonly own: (id: string) => OwnSession
    /**
     * Gives the sessions I opened myself (`isMine`) the core's tool `tool` (`core_<name>`), until
     * the scope closes: never by its name, never to another session.
     */
    readonly registerTool: (
      // biome-ignore lint/suspicious/noExplicitAny: a tool of any parameters
      tool: SessionTool<any>,
    ) => Effect.Effect<void, never, Scope.Scope>
  }
>()("@daive/core/server/runs/LinkedSessions") {}
