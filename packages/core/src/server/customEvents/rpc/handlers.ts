import { CustomEventRpcs } from "@daive/sdk/contracts"
import { Effect } from "effect"
import { CustomEventAuthor } from "../application/CustomEventAuthor.ts"
import { CustomEventDrafts } from "../application/CustomEventDrafts.ts"
import { CustomEventStore } from "../application/CustomEventStore.ts"

/** `CustomEventRpcs`: each handler hands over to its service. */
export const CustomEventHandlers = CustomEventRpcs.toLayer(
  Effect.gen(function* () {
    const store = yield* CustomEventStore
    const drafts = yield* CustomEventDrafts
    const author = yield* CustomEventAuthor
    return {
      WatchCustomEvents: () => store.entries,
      SaveCustomEvent: ({ document, previous, base }) => author.save(document, previous, base),
      DeleteCustomEvent: ({ name }) => store.remove(name),
      WatchCustomEventDrafts: () => drafts.changes,
      CreateCustomEventDraft: (input) => drafts.create(input),
      WatchCustomEventDraft: ({ id }) => drafts.watch(id),
      WriteCustomEventDraft: ({ id, document, base }) => drafts.write(id, document, base),
      DiscardCustomEventDraft: ({ id }) => drafts.discard(id),
      PromoteCustomEventDraft: ({ id, document }) => drafts.promote(id, document),
      OpenCustomEventAuthor: (input) => author.open(input),
    }
  }),
)
