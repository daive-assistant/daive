import { Annotation, REVIEW_ROUNDS_KEPT, ReviewRound, Snapshot } from "@daive/sdk/contracts"
import { Schema } from "effect"

/** The folder of the home that holds one file per session's review. */
export const REVIEWS_FOLDER = "reviews"
export const REVIEW_FILE_VERSION = 1

/** How long the file of a session no longer held is kept: a session closed then resumed finds its notes. */
export const REVIEW_KEPT_MS = 30 * 24 * 3_600_000

/**
 * `reviews/<session>.json` v1: my review of a session, apart from `sessions.json` (the list of the
 * sessions and what the plugins see do not change). `baseline` and `seen` are the snapshots the
 * changes are read against (step 2); `draft` what I write and have not sent; `plan` my notes on the
 * plan that waits (step 4); `rounds` the last 20 I sent, newest last.
 */
export const ReviewFile = Schema.Struct({
  version: Schema.Literal(REVIEW_FILE_VERSION),
  baseline: Schema.NullOr(Snapshot),
  seen: Schema.NullOr(Snapshot),
  draft: Schema.Struct({ notes: Schema.Array(Annotation), summary: Schema.String }),
  plan: Schema.NullOr(Schema.Struct({ request: Schema.String, notes: Schema.Array(Annotation) })),
  rounds: Schema.Array(ReviewRound),
})
export type ReviewFile = typeof ReviewFile.Type

export const EMPTY_REVIEW_FILE: ReviewFile = {
  version: REVIEW_FILE_VERSION,
  baseline: null,
  seen: null,
  draft: { notes: [], summary: "" },
  plan: null,
  rounds: [],
}

/** How a review's file is opened through `Home.file`: mode `0600`, as it quotes my code. */
export const REVIEW_FILE_SPEC = {
  schema: ReviewFile,
  version: REVIEW_FILE_VERSION,
  empty: EMPTY_REVIEW_FILE,
  mode: 0o600,
} as const

/** The name of a session's file, under the home. */
export const reviewFileName = (session: string): string => `${REVIEWS_FOLDER}/${session}.json`

/** The draft with `note` written: in its place when its id is known, last otherwise. Pure. */
export const withNote = (file: ReviewFile, note: Annotation): ReviewFile => {
  const known = file.draft.notes.some((one) => one.id === note.id)
  return {
    ...file,
    draft: {
      ...file.draft,
      notes: known
        ? file.draft.notes.map((one) => (one.id === note.id ? note : one))
        : [...file.draft.notes, note],
    },
  }
}

/** The draft without the note `id`. Pure. */
export const withoutNote = (file: ReviewFile, id: string): ReviewFile => ({
  ...file,
  draft: { ...file.draft, notes: file.draft.notes.filter((one) => one.id !== id) },
})

/** The file with `round` added, the oldest beyond 20 gone. Pure. */
export const withRound = (file: ReviewFile, round: ReviewRound): ReviewFile => ({
  ...file,
  rounds: [...file.rounds, round].slice(-REVIEW_ROUNDS_KEPT),
})

/** The file with the round `id` changed by `change`; the same file when it is not kept. Pure. */
export const withRoundChanged = (
  file: ReviewFile,
  id: string,
  change: (round: ReviewRound) => ReviewRound,
): ReviewFile =>
  file.rounds.some((round) => round.id === id)
    ? { ...file, rounds: file.rounds.map((round) => (round.id === id ? change(round) : round)) }
    : file

/** The number of the next round: one more than the last kept, 1 for the first. Pure. */
export const nextRoundNumber = (file: ReviewFile): number =>
  Math.max(0, ...file.rounds.map((round) => round.number)) + 1

/** Crockford's base32, lower case: no `i`, `l`, `o`, `u`. */
const BASE32 = "0123456789abcdefghjkmnpqrstvwxyz"

/** A round's id from 10 random bytes: `rv_` and 10 base32 characters. Pure. */
export const roundIdOf = (bytes: ArrayLike<number>): string =>
  `rv_${Array.from({ length: 10 }, (_, index) => BASE32[(bytes[index] ?? 0) % 32]).join("")}`
