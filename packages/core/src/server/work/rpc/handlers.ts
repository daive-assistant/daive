import { WorkRpcs } from "@daive/sdk/contracts"
import { Effect } from "effect"
import { Work } from "../application/Work.ts"

/** `WorkRpcs`: each handler hands over to its service. */
export const WorkHandlers = WorkRpcs.toLayer(
  Effect.gen(function* () {
    const work = yield* Work
    return WorkRpcs.of({
      WatchWork: ({ root }) => work.watch(root),
      StopWork: ({ id }) => work.stop(id),
    })
  }),
)
