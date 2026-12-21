import type { RunChecksEvent } from "@daive/sdk/contracts"
import { DaiveClient, reconnecting, watchStream } from "@daive/sdk/web"
import { Stream } from "effect"
import { Atom } from "effect/reactivity"
import { type HeldChecks, heldChecksWith, NO_HELD_CHECKS } from "../model/checkModel.ts"

/**
 * What the checks of a run kept, and what the command under way prints: read whole on every
 * subscription, then followed.
 */
export const runChecksAtom = Atom.family((run: string) =>
  DaiveClient.runtime.atom(
    reconnecting(
      watchStream(DaiveClient, "WatchRunChecks", { run }).pipe(
        Stream.scan(
          (): HeldChecks => NO_HELD_CHECKS,
          (held: HeldChecks, event: RunChecksEvent) => heldChecksWith(held, event),
        ),
      ),
    ),
  ),
)
