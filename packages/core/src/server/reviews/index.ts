/**
 * The reviews context: my review of what Claude changed in a session, notes on its lines and files
 * kept as a draft (`reviews/<session>.json`), sent to the session in one message, and what became
 * of each round. It reads the sessions whole (`HeldSessions`) and git (`GitReads`).
 */
import { Layer } from "effect"
import { ReviewStore } from "./application/ReviewStore.ts"
import { Reviews } from "./application/Reviews.ts"

export { ReviewStore } from "./application/ReviewStore.ts"
export { Reviews } from "./application/Reviews.ts"
export { REVIEWS_FOLDER } from "./domain/reviewFile.ts"
export { ReviewHandlers } from "./rpc/handlers.ts"

/** Every service of the context. Needs `HeldSessions`, `GitReads`, `Home` and the file system. */
export const ReviewsLive = Reviews.layer.pipe(Layer.provideMerge(ReviewStore.layer))
