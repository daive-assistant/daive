import type { ReviewBase } from "@daive/sdk/contracts"
import { DaiveClient } from "@daive/sdk/web"
import { Atom } from "effect/reactivity"

/**
 * The review of a session's changes, read against `base`: since its first message ("all") or my
 * last look ("seen", the start while I never looked). Kept alive while I go from the conversation
 * to the Changes tab and back: a note being written is in its box, the draft on the server.
 */
export const sessionReviewAtom = Atom.family((key: `${string}:${ReviewBase}`) => {
  const at = key.lastIndexOf(":")
  const session = key.slice(0, at)
  const base = key.slice(at + 1) === "seen" ? "seen" : "all"
  return DaiveClient.query("ReadSessionReview", { session, base }).pipe(Atom.keepAlive)
})

/** The key of `sessionReviewAtom`. */
export const reviewKeyOf = (session: string, base: ReviewBase) => `${session}:${base}` as const

export const saveReviewNoteAtom = DaiveClient.mutation("SaveReviewNote")
export const removeReviewNoteAtom = DaiveClient.mutation("RemoveReviewNote")
export const saveReviewSummaryAtom = DaiveClient.mutation("SaveReviewSummary")
export const discardReviewAtom = DaiveClient.mutation("DiscardReview")
export const sendReviewAtom = DaiveClient.mutation("SendReview")
export const restoreReviewRoundAtom = DaiveClient.mutation("RestoreReviewRound")
export const markReviewSeenAtom = DaiveClient.mutation("MarkReviewSeen")
export const settleReviewNoteAtom = DaiveClient.mutation("SettleReviewNote")
