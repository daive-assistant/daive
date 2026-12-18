import { type Awaited, type Session, sessionStatusLookOf } from "@daive/sdk/contracts"
import { useFormatters, useT } from "@daive/sdk/i18n/react"
import { Countdown, StateMark, sessionMarkOf } from "@daive/sdk/web"
import { SessionsWebMessages } from "../messages.ts"
import { awaitedOf, parkedSinceOf, pausedUntilOf } from "../model/sessionsModel.ts"
import { wakesAtOf } from "../model/sleepModel.ts"

const DAY_MS = 24 * 3_600_000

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

/**
 * A session's status (`StateMark`): its icon in its state's tone and its word, no pill.
 * `iconOnly`, the icon alone, its word as its accessible name and its tooltip. A request waiting
 * for me wins, by what it waits on; parked, it says since when; paused, until when; asleep, in how
 * long it wakes at the latest (`Countdown`). `still`: it does not turn, the line « Now » of the
 * same page does.
 */
export const SessionStatus = ({
  session,
  iconOnly = false,
  still = false,
}: {
  readonly session: Pick<
    Session,
    "status" | "pending" | "started" | "stoppedAt" | "pause" | "sleep"
  >
  readonly iconOnly?: boolean
  readonly still?: boolean
}) => {
  const f = useFormatters()
  const look = sessionStatusLookOf(session)
  const [first] = session.pending
  const mark = sessionMarkOf(look, first === undefined ? null : awaitedOf(first))
  const since = parkedSinceOf(session)
  const until = pausedUntilOf(session)
  // Beyond a day (a week's limit) the date comes with the time.
  const resumes =
    look === "paused" && until !== null
      ? until - Date.now() > DAY_MS
        ? f.dateTime(until)
        : f.time(until)
      : null
  const word =
    look === "parked" && since !== null
      ? SessionsWebMessages.text("statusParkedSince", { time: f.time(since) })
      : resumes !== null
        ? SessionsWebMessages.text("statusPausedUntil", { time: resumes })
        : mark.word
  const wakes = look === "asleep" ? wakesAtOf(session) : null
  const state = <StateMark {...mark} word={word} iconOnly={iconOnly} still={still} />
  return wakes === null || iconOnly ? (
    state
  ) : (
    <span className="inline-flex shrink-0 items-center gap-1.5">
      {state}
      <Countdown at={wakes} className="text-small text-tertiary" />
    </span>
  )
}
