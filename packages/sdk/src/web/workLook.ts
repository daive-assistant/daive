import {
  CircleCheck,
  CircleDashed,
  CirclePause,
  CircleSlash,
  CircleStop,
  CircleX,
  ClipboardList,
  Hand,
  Hourglass,
  MessageCircleQuestionMark,
  Moon,
  ShieldQuestionMark,
  TimerReset,
} from "lucide-react"
import {
  type Awaited,
  RunMessages,
  type RunSummary,
  runStatusText,
  runWorkState,
  type SessionStatusLook,
  sessionStatusLookOf,
  sessionWorkState,
  type Text,
  WorkMessages,
  type WorkState,
  workStateKey,
} from "../contracts/index.ts"
import { DaiveLoader, type LucideIcon, type Tone } from "../ui/index.ts"
import type { StateMarkProps } from "./StateMark.tsx"

/**
 * How each state shows, the one table: its tone, its icon and its word (`core.work`). A session
 * or a run may say more precisely what it does, in a word or an icon of its own, never in another
 * tone. Pure.
 */
export const WORK_LOOK: Readonly<
  Record<WorkState, { readonly tone: Tone; readonly icon: LucideIcon; readonly label: Text }>
> = {
  held: { tone: "neutral", icon: CirclePause, label: WorkMessages.text(workStateKey("held")) },
  working: {
    tone: "working",
    icon: DaiveLoader,
    label: WorkMessages.text(workStateKey("working")),
  },
  needsMe: {
    tone: "waiting",
    icon: ShieldQuestionMark,
    label: WorkMessages.text(workStateKey("needsMe")),
  },
  waiting: { tone: "neutral", icon: Hourglass, label: WorkMessages.text(workStateKey("waiting")) },
  done: { tone: "success", icon: CircleCheck, label: WorkMessages.text(workStateKey("done")) },
  failed: { tone: "danger", icon: CircleX, label: WorkMessages.text(workStateKey("failed")) },
  stopped: { tone: "warning", icon: CircleStop, label: WorkMessages.text(workStateKey("stopped")) },
}

/** The icon of what a session waits on, as its card has it. */
export const AWAITED_ICONS: Readonly<Record<Awaited["kind"], LucideIcon>> = {
  permission: ShieldQuestionMark,
  question: MessageCircleQuestionMark,
  plan: ClipboardList,
  confirm: Hand,
}

/**
 * The mark of a session: its state, and the word or icon of its own where it says more (`New`,
 * `Parked`, `Paused`, `Asleep`; what it waits on, by `awaited`; a restart's cut). Pure.
 */
export const sessionMarkOf = (look: SessionStatusLook, awaited: Awaited | null): StateMarkProps => {
  const state = sessionWorkState(look)
  switch (look) {
    case "new":
      return { state, word: WorkMessages.text("session.new"), icon: CircleDashed }
    case "waiting":
      return awaited === null ? { state } : { state, icon: AWAITED_ICONS[awaited.kind] }
    case "parked":
      return { state, word: WorkMessages.text("session.parked"), icon: Hourglass }
    case "paused":
      return { state, word: WorkMessages.text("session.paused"), icon: TimerReset }
    case "asleep":
      return { state, word: WorkMessages.text("session.asleep"), icon: Moon }
    case "interrupted":
      return { state, icon: CirclePause }
    default:
      return { state }
  }
}

/**
 * A session's dot where a line has room for no mark (a menu of sessions): its state's tone, from
 * the one table, and a pulse while it works. Pure.
 */
export const sessionDotOf = (
  session: Parameters<typeof sessionStatusLookOf>[0],
): { readonly tone: Tone; readonly pulse: boolean } => {
  const state = sessionWorkState(sessionStatusLookOf(session))
  return { tone: WORK_LOOK[state].tone, pulse: state === "working" }
}

/**
 * The mark of a run: its state, and the word or icon of its own where it says more
 * (`Preparing`, `Abandoning`, paused by me, cancelled, cut by a restart). Pure.
 */
export const runMarkOf = (
  run: Pick<RunSummary, "status"> & {
    readonly waitingForMe?: boolean
    readonly abandoning?: boolean
    readonly paused?: boolean
  },
): StateMarkProps => {
  const state = runWorkState(run)
  if (run.abandoning === true) return { state, word: RunMessages.text("abandoning") }
  switch (run.status) {
    case "preparing":
      return { state, word: runStatusText("preparing") }
    case "cancelled":
      return { state, icon: CircleSlash }
    case "interrupted":
      return run.paused === true
        ? { state, word: RunMessages.text("paused"), icon: CirclePause }
        : { state, icon: CirclePause }
    default:
      return { state }
  }
}

/** The word a mark says: its own, else its state's. Pure. */
export const markWordOf = (mark: Pick<StateMarkProps, "state" | "word">): Text =>
  mark.word ?? WORK_LOOK[mark.state].label
