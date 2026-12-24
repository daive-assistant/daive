import { DaveRpcs } from "@daive/sdk/contracts"
import { Effect } from "effect"
import { Dave } from "../application/Dave.ts"

/** `DaveRpcs`: each handler hands over to Dave. */
export const DaveHandlers = DaveRpcs.toLayer(
  Effect.gen(function* () {
    const dave = yield* Dave
    return DaveRpcs.of({
      OpenDave: ({ fresh }) => dave.open(fresh === true),
      ShowDavePage: (page) => dave.show(page),
    })
  }),
)
