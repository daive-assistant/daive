import { DaiveClient } from "@daive/sdk/web"
import { Atom } from "effect/reactivity"

/**
 * The review of a session's changes, read against HEAD (step 1: `base` is not read yet). Kept
 * alive while I go from the conversation to the Changes tab and back: a note being written is in
 * its box, the draft on the server.
 */
export const sessionReviewAtom = Atom.family((session: string) =>
  DaiveClient.query("ReadSessionReview", { session, base: "all" }).pipe(Atom.keepAlive),
)

export const saveReviewNoteAtom = DaiveClient.mutation("SaveReviewNote")
export const removeReviewNoteAtom = DaiveClient.mutation("RemoveReviewNote")
export const saveReviewSummaryAtom = DaiveClient.mutation("SaveReviewSummary")
export const discardReviewAtom = DaiveClient.mutation("DiscardReview")
export const sendReviewAtom = DaiveClient.mutation("SendReview")
export const restoreReviewRoundAtom = DaiveClient.mutation("RestoreReviewRound")
