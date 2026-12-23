/** The events context: what happened, dispatched once, kept 30 days, listened to by anything. */
import { Layer } from "effect"
import { EventKinds } from "./application/EventKinds.ts"
import { EventRecorder } from "./application/EventRecorder.ts"
import { Events } from "./application/Events.ts"

export { EventKinds } from "./application/EventKinds.ts"
export { EventRecorder, type EventToRecord } from "./application/EventRecorder.ts"
export { Events, type NewEvent } from "./application/Events.ts"
export { EVENTS_FOLDER } from "./domain/events.ts"
export { EventHandlers } from "./rpc/handlers.ts"

/**
 * The events, kept in the home, the kinds they are checked against, and the door that records mine.
 * Needs `Home`, `Redactor` and the file system.
 */
export const EventsLive = EventRecorder.layer.pipe(
  Layer.provideMerge(Events.layer),
  Layer.provideMerge(EventKinds.layer),
)
