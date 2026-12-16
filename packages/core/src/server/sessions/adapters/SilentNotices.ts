import { Effect, Layer } from "effect"
import { SessionNotices } from "../ports/SessionNotices.ts"

/**
 * The `SessionNotices` that tells nobody: what sessions use until notifications arrive in
 * milestone 2, which gives the adapter that reaches the person.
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
