import { CORE_EVENT_KINDS, CORE_EVENTS_OWNER } from "@daive/sdk/contracts"
import { Effect, Layer } from "effect"
import { EventKinds } from "../events/index.ts"

/**
 * The core's own kinds of event (`core.run.*`, `core.session.*`, `core.workspace.*` (collisions)
 * and `core.clock.*`), declared for as long as the server runs: what the runs and the sessions
 * record is checked against them, a rule may fire on one and the catalog lists them.
 */
export const CoreEventKinds = Layer.effectDiscard(
  Effect.gen(function* () {
    const kinds = yield* EventKinds
    yield* kinds.declare(CORE_EVENTS_OWNER, CORE_EVENT_KINDS)
  }),
)
