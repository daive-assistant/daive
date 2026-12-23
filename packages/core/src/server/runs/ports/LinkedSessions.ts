import type {
  LaunchDraft,
  PermissionDecision,
  PermissionRequest,
  Refused,
  Session,
  SessionEntry,
  SessionSpec,
} from "@daive/sdk/contracts"
import type { OwnSession, SessionCall, SessionTool } from "@daive/sdk/server"
import { Context, type Effect, type Schema, type Scope, type Stream } from "effect"

/**
 * A tool of the core's own that may carry a launch draft: the shape of the sessions' `CoreTool`,
 * which the runs may not import. Its guard asks with the draft, and its handler runs once my
 * answer launched.
 */
export interface LaunchTool<P extends Schema.Struct.Fields> extends SessionTool<P> {
  readonly draft?: (
    args: Schema.Struct.Type<P>,
    call: SessionCall,
  ) => Effect.Effect<LaunchDraft, { readonly message: string }>
  readonly alone?: (
    draft: LaunchDraft,
    call: SessionCall & { readonly toolUse: string },
  ) => Effect.Effect<boolean>
  readonly unlaunched?: {
    readonly parked: string
    readonly declined: (reason: string) => string
  }
}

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
    /**
     * Hands the session `id` over to another run, as the launcher describes it whole: the same
     * conversation, which had cost `costUsd`. Refused while it works, and when it is gone.
     */
    readonly take: (
      id: string,
      spec: SessionSpec,
      costUsd: number,
    ) => Effect.Effect<Session, Refused>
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
      // biome-ignore lint/suspicious/noExplicitAny: a tool of any parameters, maybe a `LaunchTool`
      tool: SessionTool<any>,
    ) => Effect.Effect<void, never, Scope.Scope>
    /**
     * Answers the request `card` of the session `session` by doing `act` (the sessions'
     * `SessionRequests.settle`): nobody else answers it meanwhile; `decide(value)` once it
     * succeeded, and answerable again, as it was, if it failed.
     */
    readonly settle: <A, E>(
      session: string,
      card: string,
      act: (asked: {
        readonly request: PermissionRequest
        readonly live: boolean
      }) => Effect.Effect<A, E>,
      decide: (value: A) => PermissionDecision,
    ) => Effect.Effect<A, E | Refused>
    /**
     * Posts a letter to the session `session` (the sessions' `SessionInbox.post`), in place of the
     * one of the same sender (`key` is `"<sender>:…"`): it leaves in a turn of its own when
     * `alone` and the session is ready, else with my next message. A session not held: nothing.
     */
    readonly post: (
      session: string,
      letter: {
        readonly key: string
        readonly text: string
        readonly outside: boolean
        readonly alone: boolean
      },
    ) => Effect.Effect<void>
    /** Drops the letters of `session` that have not left: every one, or those of `sender`. */
    readonly withdraw: (session: string, sender?: string) => Effect.Effect<void>
    /** Each letter as it left (`SessionInbox.sent`). */
    readonly sent: Stream.Stream<{ readonly session: string; readonly key: string }>
  }
>()("@daive/core/server/runs/LinkedSessions") {}
