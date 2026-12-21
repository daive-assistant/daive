/**
 * The attention context: what waits for me, ranked, without a model of its own. It reads the
 * sessions, the runs and the notifications through a port (`AttentionInputs`) the app fills, and
 * ranks them with pure functions (`factsOf`, `rank`).
 */
import { Attention } from "./application/Attention.ts"

export { Attention, SNOOZE_ALARM } from "./application/Attention.ts"
export {
  ATTENTION_FILE_NAME,
  type AttentionFile,
  hiddenOf,
  nextSnoozeOf,
  snoozesOf,
  withHidden,
  withSnooze,
} from "./domain/attentionFile.ts"
export {
  type AnsweredReviewInput,
  type AttentionInputsValue,
  collisionLineId,
  type DoneOf,
  doneOf,
  type Fact,
  factsOf,
} from "./domain/facts.ts"
export { compareFacts, rank, TIERS, tierOf } from "./domain/rank.ts"
export { AttentionInputs } from "./ports/AttentionInputs.ts"
export { AttentionHandlers } from "./rpc/handlers.ts"

/** Every service of the context. Needs the `AttentionInputs` port, given by the app, and the clock. */
export const AttentionLive = Attention.layer
