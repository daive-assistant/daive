import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { Refused } from "../values/Refused.ts"
import { Annotation, NOTE_BODY_LIMIT, NoteId } from "./Annotation.ts"
import {
  PlanReview,
  REVIEW_SUMMARY_LIMIT,
  ReviewBase,
  ReviewRound,
  SessionReview,
  TreeId,
} from "./Review.ts"

const session = Schema.String

/**
 * My review of what Claude changed in a session (`reviews/` of the core): notes on lines and files,
 * kept on the server as a draft, sent to the session in one message. Every one refuses with
 * `Refused`. `ReadSessionReview` is no `List…`: from step 2 on, it writes a snapshot in Daive's own
 * store (never in the repository).
 */
export class ReviewRpcs extends RpcGroup.make(
  Rpc.make("ReadSessionReview", {
    payload: { session, base: ReviewBase },
    success: SessionReview,
    error: Refused,
  }),
  /** Writes one note, new or not (by its id). */
  Rpc.make("SaveReviewNote", { payload: { session, note: Annotation }, error: Refused }),
  Rpc.make("RemoveReviewNote", { payload: { session, note: NoteId }, error: Refused }),
  Rpc.make("SaveReviewSummary", {
    payload: { session, text: Schema.String.check(Schema.isMaxLength(REVIEW_SUMMARY_LIMIT)) },
    error: Refused,
  }),
  /** Drops every note of the draft, and its summary. */
  Rpc.make("DiscardReview", { payload: { session }, error: Refused }),
  /**
   * Sends the draft to the session in one message: it starts a turn, or waits for the one under
   * way. `tree`: what the page showed (step 2), marked as seen; `base`: the changes it showed,
   * whose files' order numbers the notes.
   */
  Rpc.make("SendReview", {
    payload: { session, base: ReviewBase, tree: Schema.NullOr(TreeId) },
    success: ReviewRound,
    error: Refused,
  }),
  /** Puts the notes of a round that was never delivered back in the draft. */
  Rpc.make("RestoreReviewRound", {
    payload: { session, round: Schema.String },
    error: Refused,
  }),
  /** Marks `tree`, what the page showed (`SessionReview.tree`), as my last look. */
  Rpc.make("MarkReviewSeen", { payload: { session, tree: TreeId }, error: Refused }),
  /**
   * Settles note `n` of the delivered round `round`: `resolved` keeps where its lines are now;
   * `reopened` also writes a new note in the draft, on the lines of today, that follows it, with
   * `reply` (its own words when there is none); `open` undoes either, and drops that new note.
   */
  Rpc.make("SettleReviewNote", {
    payload: {
      session,
      round: Schema.String,
      n: Schema.Int,
      state: Schema.Literals(["resolved", "reopened", "open"]),
      reply: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(NOTE_BODY_LIMIT))),
    },
    error: Refused,
  }),
  /**
   * My notes on the plan `request` waits on (a `Block` anchor, saved by `SaveReviewNote`), placed on
   * its blocks, and my last round on an earlier plan of the session.
   */
  Rpc.make("ReadPlanReview", {
    payload: { session, request: Schema.String },
    success: PlanReview,
    error: Refused,
  }),
  /** Answers the plan request with `Deny`, its reason the notes and `reply`. Never allows anything. */
  Rpc.make("SendPlanReview", {
    payload: {
      session,
      request: Schema.String,
      reply: Schema.String.check(Schema.isMaxLength(2000)),
    },
    success: ReviewRound,
    error: Refused,
  }),
) {}
