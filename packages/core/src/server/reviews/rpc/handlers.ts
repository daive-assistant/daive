import { ReviewRpcs } from "@daive/sdk/contracts"
import { Effect } from "effect"
import { Reviews } from "../application/Reviews.ts"

/** `ReviewRpcs`: each handler hands over to its service. */
export const ReviewHandlers = ReviewRpcs.toLayer(
  Effect.gen(function* () {
    const reviews = yield* Reviews
    return ReviewRpcs.of({
      ReadSessionReview: ({ session, base }) => reviews.read(session, base),
      SaveReviewNote: ({ session, note }) => reviews.saveNote(session, note),
      RemoveReviewNote: ({ session, note }) => reviews.removeNote(session, note),
      SaveReviewSummary: ({ session, text }) => reviews.saveSummary(session, text),
      DiscardReview: ({ session }) => reviews.discard(session),
      SendReview: ({ session, base, tree }) => reviews.send(session, base, tree),
      RestoreReviewRound: ({ session, round }) => reviews.restore(session, round),
      MarkReviewSeen: ({ session, tree }) => reviews.markSeen(session, tree),
      SettleReviewNote: ({ session, round, n, state, reply }) =>
        reviews.settle(session, round, n, state, reply),
      ReadPlanReview: ({ session, request }) => reviews.readPlan(session, request),
      SendPlanReview: ({ session, request, reply }) => reviews.sendPlan(session, request, reply),
    })
  }),
)
