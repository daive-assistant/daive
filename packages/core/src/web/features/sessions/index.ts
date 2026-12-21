/**
 * Sessions: the pages (`routes.ts`), their entry in the sidebar (`nav.ts`), the active sessions
 * menu and my Claude quotas the shell mounts in its header above the page, the session components
 * the host gives the plugins, and what other features read of them: a request answered away from
 * its conversation (`RequestInPlace`, `useRequestAnswer`) and the pace of the keys that answer.
 */

export { ActiveSessionsMenu } from "./components/ActiveSessionsMenu.tsx"
export { HostCloseSessionDialog } from "./components/CloseSessionDialog.tsx"
export { SignalIcon, toneClass } from "./components/conversation/ReceiptPanel.tsx"
export {
  type RequestAnswer,
  useRequestAnswer,
} from "./components/conversation/useRequestAnswer.ts"
export { OperationPreviewView } from "./components/OperationPreviewView.tsx"
export { QuotaGauges } from "./components/QuotaGauges.tsx"
export { AutomaticWorkHeld, QuotaMenu } from "./components/QuotaMenu.tsx"
export { QuotaPill, useQuotaReached } from "./components/QuotaPill.tsx"
export { RequestInPlace } from "./components/RequestInPlace.tsx"
export { SessionConversation } from "./components/SessionConversation.tsx"
export { SessionGlimpse } from "./components/SessionGlimpse.tsx"
export { SessionLink } from "./components/SessionLink.tsx"
export { SessionRequest } from "./components/SessionRequest.tsx"
export { SessionStatus } from "./components/SessionStatus.tsx"
export { SessionTile } from "./components/SessionTile.tsx"
export { makeAppComposer } from "./data/composers.ts"
export { quotaMenuAtom } from "./data/quota.ts"
export {
  cancelSleepAtom,
  composerTextAtom,
  openSessionsAtom,
  sendToSessionAtom,
  sessionsAtom,
  shownSessionsAtom,
  wakeSessionAtom,
} from "./data/sessions.ts"
export { SessionsWebMessages } from "./messages.ts"
export {
  ANSWER_PAUSE_MS,
  answerSentWithin,
  answerSettling,
  markAnswerSent,
} from "./model/answerPace.ts"
export { inputSummary } from "./model/conversationModel.ts"
export { EFFORT_LABELS, EFFORTS, MODELS, MODES } from "./model/sessionsModel.ts"
