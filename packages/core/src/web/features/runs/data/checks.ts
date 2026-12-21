import type { RunChecksEvent } from "@daive/sdk/contracts"
import { DaiveClient, reconnecting, watchStream } from "@daive/sdk/web"
import { Effect, Stream } from "effect"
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

/**
 * Whether the folder of a run still holds the files its last round of checks saw, read once per
 * key: `run` and the number of its rounds, so that a round that ends reads it again.
 */
export const checkFreshnessAtom = Atom.family((key: string) =>
  DaiveClient.runtime.atom(
    Effect.gen(function* () {
      const client = yield* DaiveClient
      return yield* client("ReadCheckFreshness", { run: freshnessRunOf(key) })
    }),
  ),
)

/** The key of `checkFreshnessAtom` for the run `run` after `rounds` rounds. */
export const freshnessKeyOf = (run: string, rounds: number): string => `${rounds}:${run}`

const freshnessRunOf = (key: string): string => key.slice(key.indexOf(":") + 1)
