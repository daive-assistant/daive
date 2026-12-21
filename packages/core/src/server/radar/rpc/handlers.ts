import { RadarRpcs } from "@daive/sdk/contracts"
import { Effect } from "effect"
import { Radar } from "../application/Radar.ts"

/** `RadarRpcs`: each handler hands over to its service. */
export const RadarHandlers = RadarRpcs.toLayer(
  Effect.gen(function* () {
    const radar = yield* Radar
    return RadarRpcs.of({
      WatchRadar: () => radar.changes,
      ListCollisionBlocks: ({ id }) => radar.blocks(id),
      TellCollision: ({ id, keeps, seen }) => radar.tell(id, keeps, seen),
    })
  }),
)
