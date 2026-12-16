import { EventRpcs } from "@daive/sdk/contracts"
import { Effect } from "effect"
import { EventKinds } from "../application/EventKinds.ts"
import { Events } from "../application/Events.ts"

/** `EventRpcs`: the events kept, as `Events` holds them, and the kinds `EventKinds` holds. */
export const EventHandlers = EventRpcs.toLayer(
  Effect.gen(function* () {
    const events = yield* Events
    const kinds = yield* EventKinds
    return EventRpcs.of({
      WatchEvents: ({ filter }) => events.watch(filter),
      WatchEventKinds: () => kinds.changes,
    })
  }),
)
