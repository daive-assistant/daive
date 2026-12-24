import type { AnyConversation } from "../engine.ts"
import { asks } from "./asks.ts"
import { asksPermission } from "./asksPermission.ts"
import { clashA, clashB } from "./clash.ts"
import { dave } from "./dave.ts"
import { demo } from "./demo.ts"
import { echo } from "./echo.ts"
import { editAndTest } from "./editAndTest.ts"
import { eventAuthor } from "./eventAuthor.ts"
import { longTurn } from "./longTurn.ts"
import { planTwice } from "./planTwice.ts"
import { checkPiped, editAfterCheck, lintAfterEdit, subagentAfter } from "./receipts.ts"
import { reviewLoop } from "./reviewLoop.ts"
import { schemaAuthor } from "./schemaAuthor.ts"
import { workUnderWay } from "./workUnderWay.ts"
import { writing } from "./writing.ts"

export { asks } from "./asks.ts"
export { asksPermission } from "./asksPermission.ts"
export { CLASH_SETTLE, clashA, clashB } from "./clash.ts"
export { DAVE_REQUEST, dave } from "./dave.ts"
export { demo } from "./demo.ts"
export { echo, HANG_CUE } from "./echo.ts"
export { editAndTest } from "./editAndTest.ts"
export { EVENT_REQUEST, eventAuthor } from "./eventAuthor.ts"
export { longTurn } from "./longTurn.ts"
export { FIRST_PLAN, planTwice, SECOND_PLAN } from "./planTwice.ts"
export { checkPiped, editAfterCheck, lintAfterEdit, subagentAfter } from "./receipts.ts"
export { reviewLoop } from "./reviewLoop.ts"
export { SCHEMA_REQUEST, schemaAuthor } from "./schemaAuthor.ts"
export {
  WORK_AGENT_FAILS,
  WORK_CHECKS_END,
  WORK_MANY,
  WORK_MANY_TASKS,
  WORK_RECEIVERS_ASK,
  WORK_SENDERS_END,
  WORK_TESTS_END,
  workUnderWay,
} from "./workUnderWay.ts"
export { writing } from "./writing.ts"

/**
 * The core's conversations. `echo` plays for a session that asked for none; `edit-and-test` works
 * on a file, `asks` asks every kind of question, `long-turn` holds halfway on a cue; `demo` is a
 * whole session as the session page shows it; `asks-permission` asks one permission and waits;
 * `writing` writes a long answer, for the measures of the Devtools and the bench;
 * `edit-after-check`, `check-piped`, `lint-after-edit` and `subagent-after` show what a receipt says;
 * `work-under-way` runs tasks of every kind, in the background and in the foreground;
 * `review-loop` writes, then answers a review of three notes; `plan-twice` proposes a plan, and
 * another once kept planning; `clash-a` and `clash-b`, in two worktrees, change the same lines
 * for the collision radar; `schema-author` and `event-author` write a new schema and a new event with me,
 * beside their editors; `dave` says what I made, then writes a variable.
 */
export const CORE_CONVERSATIONS: ReadonlyArray<AnyConversation> = [
  echo,
  editAndTest,
  asks,
  asksPermission,
  longTurn,
  demo,
  writing,
  editAfterCheck,
  checkPiped,
  lintAfterEdit,
  subagentAfter,
  workUnderWay,
  reviewLoop,
  planTwice,
  clashA,
  clashB,
  schemaAuthor,
  eventAuthor,
  dave,
]
