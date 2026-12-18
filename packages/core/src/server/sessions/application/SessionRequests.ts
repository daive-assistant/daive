import type { PermissionDecision, PermissionRequest, Refused } from "@daive/sdk/contracts"
import { Context, type Effect } from "effect"

/**
 * Answering a request of a session by doing something: the launch card's way (`AnswerLaunch`),
 * never `AnswerPermission`. Made by `SessionsService`, with `HeldSessions`.
 */
export class SessionRequests extends Context.Service<
  SessionRequests,
  {
    /**
     * Answers the request `card` of `session` by doing `act`: unanswerable from the moment `act`
     * starts (a second answer gets `notAsked`); answered with `decide(value)` once it succeeded (a
     * live call resumes, a parked card goes, the session is not woken); answerable again, as it
     * was, if it failed.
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
  }
>()("@daive/core/server/sessions/SessionRequests") {}
