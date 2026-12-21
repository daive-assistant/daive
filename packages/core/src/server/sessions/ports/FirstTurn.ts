import type { Session } from "@daive/sdk/contracts"
import { Context, type Effect } from "effect"

/**
 * What happens as a session's first turn begins, before Claude reads its first message: the
 * review takes the checkout as it was then (`app/FirstTurnLive.ts`, on the reviews' `Baselines`).
 * The sessions know nothing of the review. Optional: without it (a test of the sessions alone),
 * nothing happens.
 */
export class FirstTurn extends Context.Service<
  FirstTurn,
  {
    /** The first turn of `session` begins. Never fails; the turn waits 5 s for it at most. */
    readonly begins: (session: Session) => Effect.Effect<void>
  }
>()("@daive/core/server/sessions/FirstTurn") {}
