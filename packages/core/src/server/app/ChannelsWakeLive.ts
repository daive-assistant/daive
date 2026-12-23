import { CORE_EVENTS_OWNER } from "@daive/sdk/contracts"
import { Clock, Effect, Layer, Stream } from "effect"
import { Events } from "../events/index.ts"
import { Channels } from "../store/index.ts"

const SLEPT = `${CORE_EVENTS_OWNER}.clock.slept`

/**
 * Has the channels of the plugins opened again once the machine wakes, wired by the app since the
 * store knows no event: the clock records that it slept (`core.clock.slept`), and a connection that
 * died meanwhile does not always say so.
 */
export const ChannelsWakeLive = Layer.effectDiscard(
  Effect.gen(function* () {
    const channels = yield* Channels
    const events = yield* Events
    yield* events.follow({ at: yield* Clock.currentTimeMillis, id: "" }).pipe(
      Stream.filter((event) => event.name === SLEPT),
      Stream.runForEach(() => channels.slept),
      Effect.forkScoped,
    )
  }),
)
