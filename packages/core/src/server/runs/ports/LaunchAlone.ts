import type { LaunchDraft, Session } from "@daive/sdk/contracts"
import { Context, type Effect } from "effect"

/**
 * The port through which a launch Claude asks for from a session may leave without my card: I let
 * it, for that action as I saw it, in the space whose Buddy the session is. Its adapter is in
 * `app/` (`LaunchAloneLive`), on the spaces; `runs/` may not import `spaces/`.
 */
export class LaunchAlone extends Context.Service<
  LaunchAlone,
  {
    /**
     * Whether `draft` of `session` leaves alone now. A `true` counts its runs in the day of the
     * space: it is asked once, just before they are launched.
     */
    readonly take: (session: Session, draft: LaunchDraft) => Effect.Effect<boolean>
  }
>()("@daive/core/server/runs/LaunchAlone") {}
