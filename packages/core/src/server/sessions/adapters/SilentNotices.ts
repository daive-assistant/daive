import { Effect, Layer } from "effect"
import { SessionNotices } from "../ports/SessionNotices.ts"

/**
 * The `SessionNotices` that tells nobody: what the sessions are given where no notification is
 * wanted (a test of the context alone). The adapter that reaches the person is the app's, which
 * sees the notifications (`app/SessionNoticesLive.ts`).
 */
export const SilentNotices = {
  layer: Layer.succeed(
    SessionNotices,
    SessionNotices.of({
      notify: Effect.fn("sessions.SessionNotices.notify")(
        (_session, _kind, _level, _request) => Effect.void,
      ),
    }),
  ),
}
