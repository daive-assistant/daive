/**
 * The events I write: a kind of event each, one file each in the project (`events/<name>.json`),
 * the drafts of new ones and their author (Claude). Their kinds are given to the `events` context
 * (`EventKinds.custom`), which checks what is recorded against them and shows them to whatever
 * picks an event.
 */
import { Layer } from "effect"
import { CustomEventAuthor } from "./application/CustomEventAuthor.ts"
import { CustomEventDrafts } from "./application/CustomEventDrafts.ts"

export {
  CUSTOM_EVENT_REFERENCE,
  CustomEventAuthor,
  customEventInstructions,
} from "./application/CustomEventAuthor.ts"
export { CustomEventDrafts } from "./application/CustomEventDrafts.ts"
export { CustomEventStore } from "./application/CustomEventStore.ts"
export { CustomEventHandlers } from "./rpc/handlers.ts"

/** The drafts and the author. Needs `CustomEventStore`, the `ToolRegistry` and the SDK's `Sessions`. */
export const CustomEventEditingLive = CustomEventAuthor.layer.pipe(
  Layer.provideMerge(CustomEventDrafts.layer),
)
