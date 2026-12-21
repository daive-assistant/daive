import { Schema } from "effect"
import { CheckoutDiff } from "../workspaces/Workspace.ts"
import { Anchor, Annotation, NotePlacement } from "./Annotation.ts"

/** The most notes one review sends, and the longest message it makes. */
export const REVIEW_NOTES_LIMIT = 100
export const REVIEW_LENGTH_LIMIT = 48_000

/** How many rounds a session's review keeps: the oldest go first. */
export const REVIEW_ROUNDS_KEPT = 20

/** The longest overall note of a review. */
export const REVIEW_SUMMARY_LIMIT = 4000

export const TreeId = Schema.String.check(Schema.isPattern(/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/))

/** A checkout as it was, written in Daive's own object store (step 2). */
export const Snapshot = Schema.Struct({
  tree: TreeId,
  head: Schema.NullOr(Schema.String),
  root: Schema.String,
  at: Schema.Number,
  /** Changed files left out: over 1 MiB, or beyond 300. */
  skipped: Schema.Int,
})
export type Snapshot = typeof Snapshot.Type

/** What the changes are read against: since the first message, or since my last look. */
export const ReviewBase = Schema.Literals(["all", "seen"])
export type ReviewBase = typeof ReviewBase.Type

/** What Claude says of a note, the last time it did. */
export const ReviewClaim = Schema.Struct({
  said: Schema.Literals(["done", "notDone", "question"]),
  words: Schema.String.check(Schema.isMaxLength(200)),
  at: Schema.Number,
})
export type ReviewClaim = typeof ReviewClaim.Type

/** A note as it was sent, numbered, and what became of it. */
export const ReviewNote = Schema.Struct({
  /** Its number in the message. */
  n: Schema.Int,
  /** What I saw and wrote. */
  note: Annotation,
  /**
   * Its anchor on the text Claude found when it got the note: what the verdict starts from;
   * null: already gone.
   */
  from: Schema.NullOr(Anchor),
  /** What Claude says of it, the last time it did. */
  claim: Schema.NullOr(ReviewClaim),
  settled: Schema.NullOr(
    Schema.Struct({
      state: Schema.Literals(["resolved", "reopened"]),
      at: Schema.Number,
      placement: NotePlacement,
    }),
  ),
})
export type ReviewNote = typeof ReviewNote.Type

/** One review I sent to a session: its notes, and when Claude got it and answered. */
export class ReviewRound extends Schema.Class<ReviewRound>("ReviewRound")({
  /** "rv_" + 10 base32 characters. */
  id: Schema.String,
  /** 1, 2, … per session. */
  number: Schema.Int,
  kind: Schema.Literals(["changes", "plan"]),
  summary: Schema.String,
  notes: Schema.Array(ReviewNote),
  sentAt: Schema.Number,
  /** When it entered the conversation, then when the first turn after it ended. */
  deliveredAt: Schema.NullOr(Schema.Number),
  answeredAt: Schema.NullOr(Schema.Number),
  /** Its notes were put back in the draft. */
  restoredAt: Schema.NullOr(Schema.Number),
  /** The checkout when Claude got it (step 2). */
  tree: Schema.NullOr(TreeId),
  /** The plan it is about (step 4). */
  plan: Schema.NullOr(Schema.String),
}) {}

/** Whether a round reached the conversation, waits in its queue, or neither. */
export const ReviewDelivery = Schema.Literals(["queued", "delivered", "lost"])
export type ReviewDelivery = typeof ReviewDelivery.Type

/** What the Changes tab of a session shows and lets me write. */
export const SessionReview = Schema.Struct({
  base: Schema.Struct({
    used: Schema.Literals(["start", "seen", "head"]),
    at: Schema.NullOr(Schema.Number),
    /** HEAD does not descend from the base's: rebased, or another branch. */
    rewritten: Schema.Boolean,
  }),
  /** What `diff` shows: `SendReview` and `MarkReviewSeen` give it back. null: no snapshot (step 1, or it failed). */
  tree: Schema.NullOr(TreeId),
  skipped: Schema.Int,
  diff: CheckoutDiff,
  draft: Schema.Struct({
    notes: Schema.Array(Schema.Struct({ note: Annotation, place: NotePlacement })),
    summary: Schema.String,
  }),
  /** Newest first, at most 20; `now`: the unsettled notes of a delivered round, by number. */
  rounds: Schema.Array(
    Schema.Struct({
      round: ReviewRound,
      delivery: ReviewDelivery,
      now: Schema.Record(
        Schema.String,
        Schema.Struct({
          place: NotePlacement,
          /** Whether its file changed since `round.tree`; null without a snapshot. */
          fileChanged: Schema.NullOr(Schema.Boolean),
        }),
      ),
    }),
  ),
})
export type SessionReview = typeof SessionReview.Type

/**
 * My notes on the plan a session waits on (step 4): the draft placed on its blocks, and the last
 * round I sent on an earlier plan of the session, with that plan's text (`round.plan`): the card
 * shows what changed since my notes, and what became of each.
 */
export const PlanReview = Schema.Struct({
  notes: Schema.Array(Schema.Struct({ note: Annotation, place: NotePlacement })),
  previous: Schema.NullOr(Schema.Struct({ plan: Schema.String, round: ReviewRound })),
})
export type PlanReview = typeof PlanReview.Type
