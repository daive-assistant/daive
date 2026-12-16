/** The events context: what happened, dispatched once, kept 30 days, listened to by anything. */
import { Layer } from "effect"
import { EventKinds } from "./application/EventKinds.ts"
import { Events } from "./application/Events.ts"

export { EventKinds } from "./application/EventKinds.ts"
export { Events, type NewEvent } from "./application/Events.ts"
export { EVENTS_FOLDER } from "./domain/events.ts"
export { EventHandlers } from "./rpc/handlers.ts"

/**
 * The events, kept in the home, and the kinds they are checked against. Needs `Home`, `Redactor`
 * and the file system.
 */
export const EventsLive = Events.layer.pipe(Layer.provideMerge(EventKinds.layer))
