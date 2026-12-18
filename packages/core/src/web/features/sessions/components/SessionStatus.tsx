import { type Session, type SessionStatusLook, sessionStatusLookOf } from "@daive/sdk/contracts"
import { useFormatters, useT } from "@daive/sdk/i18n/react"
import { Tooltip } from "@daive/sdk/ui"
import {
  CircleCheck,
  CircleDashed,
  CirclePause,
  CircleStop,
  CircleX,
  ClipboardList,
  Hand,
  Hourglass,
  LoaderCircle,
  type LucideIcon,
  MessageCircleQuestionMark,
  ShieldQuestionMark,
  TimerReset,
} from "lucide-react"
import { SessionsWebMessages } from "../messages.ts"
import {
  type Awaited,
  parkedSinceOf,
  pausedUntilOf,
  STATUS,
  type StatusTone,
} from "../model/sessionsModel.ts"

const DAY_MS = 24 * 3_600_000

/** The icon of each status. */
export const STATUS_ICONS: Readonly<Record<SessionStatusLook, LucideIcon>> = {
  new: CircleDashed,
  idle: CircleCheck,
  running: LoaderCircle,
  waiting: ShieldQuestionMark,
  parked: Hourglass,
  failed: CircleX,
  interrupted: CirclePause,
  stopped: CircleStop,
  paused: TimerReset,
}

/** The icon of what a session waits on, as its card has it. */
export const AWAITED_ICONS: Readonly<Record<Awaited["kind"], LucideIcon>> = {
  permission: ShieldQuestionMark,
  question: MessageCircleQuestionMark,
  plan: ClipboardList,
  confirm: Hand,
}

const AWAITED_WORDS = {
  permission: "rowWaiting",
  question: "rowQuestion",
  plan: "rowPlan",
  confirm: "rowConfirm",
} as const

/**
 * What a session waits on, in the words of its card: "Waiting for my go-ahead · Bash" and the command
 * in mono, "Asks me a question · Base: Which branch…", "Proposes a plan".
 */
export const AwaitedWords = ({ awaited }: { readonly awaited: Awaited }) => {
  const t = useT(SessionsWebMessages)
  const subject = awaited.kind === "plan" ? "" : awaited.subject
  return (
    <span className="flex min-w-0 items-center gap-1.5">
      <span className="shrink-0 text-waiting">
        {t(AWAITED_WORDS[awaited.kind])}
        {awaited.kind === "permission" ? ` · ${awaited.tool}` : subject === "" ? "" : " ·"}
      </span>
      {subject === "" ? null : (
        <span
          className={`min-w-0 truncate text-secondary ${awaited.kind === "permission" ? "font-mono text-mono-sm" : ""}`}
        >
          {subject}
        </span>
      )}
    </span>
  )
}

/** The color of a status's icon, by its tone: theme tokens, written out whole. */
export const TONE_ICON: Readonly<Record<StatusTone, string>> = {
  neutral: "text-tertiary",
  working: "text-working-dot",
  waiting: "text-waiting-dot",
  warning: "text-warning-dot",
  success: "text-success-dot",
  danger: "text-danger-dot",
}

/** The icon of a session's status, spinning while it works. */
export const StatusIcon = ({
  look,
  icon,
  className = "size-4",
}: {
  readonly look: SessionStatusLook
  /** In place of the status's own: what it waits on (a question, a plan), in the same tone. */
  readonly icon?: LucideIcon | undefined
  readonly className?: string
}) => {
  const Icon = icon ?? STATUS_ICONS[look]
  return (
    <Icon
      aria-hidden
      className={`shrink-0 ${className} ${TONE_ICON[STATUS[look].tone]} ${look === "running" ? "animate-spin motion-reduce:animate-none" : ""}`}
    />
  )
}

/**
 * A session's status,  its icon in its tone and its word in 12 px, no pill.
 * `iconOnly`, the icon alone, its word as its accessible name and its tooltip. A request waiting
 * for me wins; parked, it says since when.
 */
export const SessionStatus = ({
  session,
  iconOnly = false,
}: {
  readonly session: Pick<Session, "status" | "pending" | "started" | "stoppedAt" | "pause">
  readonly iconOnly?: boolean
}) => {
  const t = useT(SessionsWebMessages)
  const f = useFormatters()
  const look = sessionStatusLookOf(session)
  const since = parkedSinceOf(session)
  const until = pausedUntilOf(session)
  // Beyond a day (a week's limit) the date comes with the time.
  const resumes =
    look === "paused" && until !== null
      ? until - Date.now() > DAY_MS
        ? f.dateTime(until)
        : f.time(until)
      : null
  const label =
    look === "parked" && since !== null
      ? t("statusParkedSince", { time: f.time(since) })
      : resumes !== null
        ? t("statusPausedUntil", { time: resumes })
        : t(STATUS[look].label)
  if (iconOnly) {
    return (
      <Tooltip content={label}>
        <span data-status={look} className="inline-flex shrink-0">
          <StatusIcon look={look} />
          <span className="sr-only">{label}</span>
        </span>
      </Tooltip>
    )
  }
  return (
    <span
      data-status={look}
      className="inline-flex shrink-0 items-center gap-1.5 text-small font-medium whitespace-nowrap text-secondary"
    >
      <StatusIcon look={look} />
      {label}
    </span>
  )
}
