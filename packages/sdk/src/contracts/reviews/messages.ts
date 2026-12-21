import { defineMessages, type Formatters } from "../../i18n/index.ts"

/**
 * What the reviews context says, namespace `core.reviews`: why a note or a review is refused, and
 * why a note's lines could not be read (`unread.*`, a `NotePlacement` of `Unread`).
 */
export const ReviewsMessages = defineMessages("core.reviews", {
  en: {
    nothingToSend: "Nothing to send: write a note first.",
    tooManyNotes: (p: { count: number }) =>
      `100 notes at most in one review (you have ${p.count}).`,
    tooLong: (p: { length: number }, f: Formatters) =>
      `The review is too long (${f.number(p.length)} characters, ${f.number(48_000)} at most). Shorten it or split it.`,
    outsideFolder: "This path is outside the session's folder.",
    planGone: "This plan no longer waits for an answer.",
    planTooLong: (p: { length: number }, f: Formatters) =>
      `The review of this plan is too long (${f.number(p.length)} characters, ${f.number(20_000)} at most). Shorten it.`,
    notRepository: "This folder is not a git repository. Daive has nothing to compare.",
    /** A `Lines` anchor whose quote does not hold one line per line it names. */
    linesMismatch: "The quoted lines do not match the lines the note is on.",
    /** A `Block` anchor given to the review of the changes: it belongs to a plan's card. */
    planNote: "A note on a plan is written on the plan's card.",
    suggestionNewOnly: "Only lines of the file as it is now take a suggested change.",
    roundUnknown: "This review is no longer kept.",
    roundDelivered: "Claude already got this review.",
    roundQueued: "This review still waits for its turn.",
    /** A note settled before Claude got its review. */
    roundNotDelivered: "Claude has not got this review yet.",
    noteUnknown: "This note is not in that review.",
    /** `MarkReviewSeen` on a tree Daive no longer holds. */
    treeUnknown: "Daive no longer has what this page showed. Refresh it.",
    "unread.tooLarge": "This file is over 1 MiB: Daive does not read it.",
    "unread.unreadable": "Daive could not read this file.",
    "unread.outside": "This path is outside the session's folder.",
    "unread.tooMany": "Daive reads 100 files at most for one review.",
  },
})
