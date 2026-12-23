import { SpaceRpcs } from "@daive/sdk/contracts"
import { Effect } from "effect"
import { SpaceStore } from "../application/SpaceStore.ts"
import { Spaces } from "../application/Spaces.ts"
import { spaceOf } from "../domain/spacesFile.ts"

/** `SpaceRpcs`: each handler hands over to the spaces or to their store. */
export const SpaceHandlers = SpaceRpcs.toLayer(
  Effect.gen(function* () {
    const spaces = yield* Spaces
    const store = yield* SpaceStore
    return SpaceRpcs.of({
      WatchSpaces: () => spaces.summaries,
      WatchSpace: ({ id }) => spaces.view(id),
      SaveSpace: ({ id, draft }) => Effect.map(store.save(id, draft), spaceOf),
      RemoveSpace: ({ id }) => store.remove(id),
      ParkSpace: ({ id, parked }) => store.change(id, { parked }),
      KeepSpaceRun: ({ id, run }) => store.keepRun(id, run),
      OpenSpaceBuddy: ({ id, fresh }) =>
        Effect.map(spaces.buddy(id, fresh === true), (session) => ({ session })),
      LetSpaceAlone: ({ id, subject, digest }) => spaces.letAlone(id, subject, digest),
      SetSpaceBuddy: ({ id, awake, alonePerDay }) => spaces.setBuddy(id, awake, alonePerDay),
    })
  }),
)
