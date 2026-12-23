import { SpaceRpcs } from "@daive/sdk/contracts"
import { Effect } from "effect"
import { SpaceAuthor } from "../application/SpaceAuthor.ts"
import { SpaceDrafts } from "../application/SpaceDrafts.ts"
import { SpaceStore } from "../application/SpaceStore.ts"
import { Spaces } from "../application/Spaces.ts"
import { spaceOf } from "../domain/spacesFile.ts"

/** `SpaceRpcs`: each handler hands over to the spaces or to their store. */
export const SpaceHandlers = SpaceRpcs.toLayer(
  Effect.gen(function* () {
    const spaces = yield* Spaces
    const store = yield* SpaceStore
    const drafts = yield* SpaceDrafts
    const author = yield* SpaceAuthor
    return SpaceRpcs.of({
      WatchSpaces: () => spaces.summaries,
      WatchSpace: ({ id }) => spaces.view(id),
      WatchSpacePreview: ({ follows }) => spaces.preview(follows),
      CreateSpace: ({ draft, alone, message, from }) => {
        const make = spaces.create(draft, alone, message)
        return Effect.map(
          from === null ? make : drafts.promote(from, make),
          ({ space, unsent }) => ({ space: spaceOf(space), unsent }),
        )
      },
      WatchSpaceDrafts: () => drafts.changes,
      CreateSpaceDraft: ({ id, document }) => drafts.create(id, document),
      WatchSpaceDraft: ({ id }) => drafts.watch(id),
      WriteSpaceDraft: ({ id, document, base }) => drafts.write(id, document, base),
      DiscardSpaceDraft: ({ id }) => drafts.discard(id),
      OpenSpaceAuthor: (input) => author.open(input),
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
