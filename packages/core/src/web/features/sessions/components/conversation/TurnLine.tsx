import { StateMark, type StateMarkProps } from "@daive/sdk/web"
import { CircleDashed, TimerReset } from "lucide-react"
import { SessionsWebMessages } from "../../messages.ts"
import type { TurnStatus } from "../../model/turnsModel.ts"

/** How a turn went, as a state: its word, and the icon of its own a pause or a cut takes. */
const MARKS: Readonly<Record<TurnStatus, StateMarkProps>> = {
  running: { state: "working", word: SessionsWebMessages.text("turnRunning") },
  paused: { state: "waiting", word: SessionsWebMessages.text("turnPaused"), icon: TimerReset },
  done: { state: "done", word: SessionsWebMessages.text("turnDone") },
  failed: { state: "failed", word: SessionsWebMessages.text("turnFailed") },
  unfinished: {
    state: "stopped",
    word: SessionsWebMessages.text("turnUnfinished"),
    icon: CircleDashed,
  },
}

/** How a turn went (`StateMark`): working, waiting on Claude's limit, done, failed, cut short. */
export const TurnStatusIcon = ({ status }: { readonly status: TurnStatus }) => (
  <StateMark {...MARKS[status]} size="sm" iconOnly />
)
