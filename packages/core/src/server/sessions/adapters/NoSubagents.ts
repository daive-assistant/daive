import { Refused, SessionsMessages } from "@daive/sdk/contracts"
import { Effect, Layer } from "effect"
import { SessionSubagents } from "../ports/SessionSubagents.ts"

/**
 * The `SessionSubagents` that offers nothing: what the sessions' handlers are given where there is
 * no catalog (a test of the context alone). The adapter that reads the catalog is the app's
 * (`app/SessionSubagentsLive.ts`).
 */
export const NoSubagents = {
  layer: Layer.succeed(
    SessionSubagents,
    SessionSubagents.of({
      offered: Effect.fn("sessions.SessionSubagents.offered")(() => Effect.succeed([])),
      brief: Effect.fn("sessions.SessionSubagents.brief")((_session, _spec, key: string) =>
        Effect.fail(new Refused({ message: SessionsMessages.text("subagentGone", { key }) })),
      ),
      sightOf: Effect.fn("sessions.SessionSubagents.sightOf")(() => Effect.succeed(null)),
    }),
  ),
}
