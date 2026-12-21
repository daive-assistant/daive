import {
  type Annotation,
  type BlockAnchor,
  followBlock,
  type NotePlacement,
  type PermissionRequest,
  planBlocksOf,
  planPartsOf,
  planTextOf,
  type ReviewRound,
} from "@daive/sdk/contracts"
import type { ReviewFile } from "./reviewFile.ts"

/**
 * My notes on a plan Claude proposes (`ExitPlanMode`), kept in `plan` of a review's file while the
 * plan waits: one plan at a time, the notes of a plan no longer waiting left behind. Pure.
 */

/** The tool of a plan's request. */
export const PLAN_TOOL = "ExitPlanMode"

/** The request `request` of `pending` when it is a plan that waits; `null` otherwise. */
export const waitingPlanOf = (
  pending: ReadonlyArray<PermissionRequest>,
  request: string,
): PermissionRequest | null =>
  pending.find((one) => one.id === request && one.tool === PLAN_TOOL) ?? null

/** The blocks of a plan's request, as its card draws them: the body below its title. */
export const blocksOfRequest = (request: PermissionRequest): ReadonlyArray<string> =>
  planBlocksOf(planPartsOf(planTextOf(request.input)).body)

/** The anchor of a note on a plan; `null` for a note on the code. */
const blockOf = (note: Annotation): BlockAnchor | null =>
  note.anchor._tag === "Block" ? note.anchor : null

/** My notes on the plan `request`: none when the file keeps those of another plan. */
export const planNotesOf = (file: ReviewFile, request: string): ReadonlyArray<Annotation> =>
  file.plan?.request === request ? file.plan.notes : []

/**
 * The file with the note on a plan written: in its place when its id is known, last otherwise.
 * A note on another plan than the one kept starts that plan's notes afresh.
 */
export const withPlanNote = (file: ReviewFile, note: Annotation): ReviewFile => {
  const request = blockOf(note)?.request ?? ""
  const notes = planNotesOf(file, request)
  const known = notes.some((one) => one.id === note.id)
  return {
    ...file,
    plan: {
      request,
      notes: known ? notes.map((one) => (one.id === note.id ? note : one)) : [...notes, note],
    },
  }
}

/** The file without the note `id` on the plan. */
export const withoutPlanNote = (file: ReviewFile, id: string): ReviewFile =>
  file.plan === null
    ? file
    : { ...file, plan: { ...file.plan, notes: file.plan.notes.filter((one) => one.id !== id) } }

/** The notes placed on the blocks of a plan. */
export const placedOnPlan = (
  notes: ReadonlyArray<Annotation>,
  blocks: ReadonlyArray<string>,
): ReadonlyArray<{ readonly note: Annotation; readonly place: NotePlacement }> =>
  notes.map((note) => {
    const anchor = blockOf(note)
    return { note, place: anchor === null ? { _tag: "Gone" } : followBlock(anchor, blocks) }
  })

/** The block a placed note is on, for the order of the message: a note gone comes last. */
export const blockRankOf = (place: NotePlacement): number =>
  place._tag === "Here" || place._tag === "Changed" ? place.start : Number.MAX_SAFE_INTEGER

/** The plan request a round of notes on a plan answered; `null` for a round on the code. */
export const requestOfRound = (round: ReviewRound): string | null => {
  if (round.kind !== "plan") return null
  const anchor = round.notes.map((one) => one.note.anchor).find((one) => one._tag === "Block")
  return anchor?._tag === "Block" ? anchor.request : null
}

/**
 * My last round on another plan of the session than `request`, with that plan's text: what the
 * card of the plan that waits compares itself to. `null` when I never sent one.
 */
export const previousPlanOf = (
  file: ReviewFile,
  request: string,
): { readonly plan: string; readonly round: ReviewRound } | null => {
  const round = file.rounds.findLast(
    (one) => one.kind === "plan" && one.plan !== null && requestOfRound(one) !== request,
  )
  return round === undefined || round.plan === null ? null : { plan: round.plan, round }
}
