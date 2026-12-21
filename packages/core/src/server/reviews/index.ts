/**
 * The reviews context: my review of what Claude changed in a session, notes on its lines and files
 * kept as a draft (`reviews/<session>.json`), sent to the session in one message, and what became
 * of each round. It reads the sessions whole (`HeldSessions`) and git (`GitReads`, and the
 * snapshots of `GitSnapshots`, the start of a session's changes and my last look).
 */
import { Layer } from "effect"
import { Baselines } from "./application/Baselines.ts"
import { ReviewStore } from "./application/ReviewStore.ts"
import { Reviews } from "./application/Reviews.ts"

export { Baselines } from "./application/Baselines.ts"
export { ReviewStore } from "./application/ReviewStore.ts"
export { Reviews } from "./application/Reviews.ts"
export { REVIEWS_FOLDER } from "./domain/reviewFile.ts"
export type { AnsweredReview } from "./domain/rounds.ts"
export { ReviewHandlers } from "./rpc/handlers.ts"

/**
 * The start of the sessions' changes and the files of the reviews: what the sessions' first turn
 * needs (`FirstTurn`), built under them. Needs `GitReads`, `GitSnapshots`, `Home` and the file
 * system.
 */
export const ReviewBaselinesLive = Baselines.layer.pipe(Layer.provideMerge(ReviewStore.layer))

/** The review itself. Needs `ReviewBaselinesLive`, `HeldSessions`, `GitReads` and `GitSnapshots`. */
export const ReviewsLive = Reviews.layer
