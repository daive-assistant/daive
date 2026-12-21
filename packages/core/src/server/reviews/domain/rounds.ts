import {
  type Anchor,
  type Annotation,
  type NotePlacement,
  type ReviewClaim,
  type ReviewNote,
  ReviewRound,
} from "@daive/sdk/contracts"
import type { Claim } from "./claims.ts"
import { type ReviewFile, withRoundChanged } from "./reviewFile.ts"

/**
 * What the desk reads of a session's review: its last round on the changes that Claude answered,
 * how many of its notes are still open, and how many of those have lines that moved since Claude
 * got them. Read in the review's file, never in the conversation.
 */
export interface AnsweredReview {
  readonly session: string
  readonly id: string
  readonly round: number
  readonly answeredAt: number
  readonly open: number
  readonly changed: number
}

/** The last round on the changes that Claude answered, unless its notes went back in the draft. Pure. */
export const lastAnsweredOf = (file: ReviewFile): ReviewRound | null =>
  file.rounds.findLast(
    (round) => round.kind === "changes" && round.answeredAt !== null && round.restoredAt === null,
  ) ?? null

/** The notes of a round I did not settle yet. Pure. */
export const openNotesOf = (round: ReviewRound): ReadonlyArray<ReviewNote> =>
  round.notes.filter((one) => one.settled === null)

/**
 * Whether the lines of a note moved since Claude got them, by where they are now: changed, gone,
 * back, or their neighbours changed. `null` when that cannot be told (unread). A whole file is
 * told by the file's own change, which this does not read: `false`. Pure.
 */
export const linesMovedOf = (from: Anchor | null, place: NotePlacement): boolean | null => {
  if (from === null) return false
  if (place._tag === "Unread") return null
  if (from._tag === "File") return place._tag === "Gone"
  if (place._tag === "Here") return place.near
  return true
}

/**
 * The file with the claims Claude made in one message, on its last round delivered: the last
 * word on a note wins, until the next round. The same file when no claim is about one of its
 * notes, or none changed. Pure.
 */
export const withClaims = (
  file: ReviewFile,
  claims: ReadonlyMap<number, Claim>,
  at: number,
): ReviewFile => {
  if (claims.size === 0) return file
  const round = file.rounds.findLast((one) => one.deliveredAt !== null && one.deliveredAt <= at)
  if (round === undefined) return file
  let changed = false
  const notes = round.notes.map((one): ReviewNote => {
    const claim = claims.get(one.n)
    if (claim === undefined) return one
    if (one.claim?.said === claim.said && one.claim.words === claim.words) return one
    changed = true
    const next: ReviewClaim = { said: claim.said, words: claim.words, at }
    return { ...one, claim: next }
  })
  return changed
    ? withRoundChanged(file, round.id, (one) => new ReviewRound({ ...one, notes }))
    : file
}

/** Whether `note` of the draft was written by reopening note `n` of round `round`. Pure. */
export const followsNote = (note: Annotation, round: number, n: number): boolean =>
  note.follows?.round === round && note.follows.n === n
