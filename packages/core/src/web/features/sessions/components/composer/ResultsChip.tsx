import { aloneHeldUntil, parseEventLetter, plainLine, type Session } from "@daive/sdk/contracts"
import { useT, useText } from "@daive/sdk/i18n/react"
import { useNow } from "@daive/sdk/ui"
import { eventKindsValueAtom } from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { Diamond, Zap } from "lucide-react"
import type { ReactNode } from "react"
import { nextMessageRunsOf, RunsWebMessages, sessionRunsAtom } from "../../../runs/index.ts"
import { preferencesAtom } from "../../../settings/index.ts"
import { SessionsWebMessages } from "../../messages.ts"

/** Whether `session` will not start a turn by itself for a letter: I stopped it, or it broke. */
const holdsLetters = (session: Session) =>
  (session.stoppedAt ?? null) !== null ||
  session.status === "failed" ||
  session.status === "interrupted"

/** The chip's frame: one line, its icon, its words. */
const ChipLine = ({
  icon: Icon,
  children,
}: {
  readonly icon: typeof Diamond
  readonly children: ReactNode
}) => (
  <p
    role="status"
    className="flex min-w-0 items-center gap-2 rounded-lg bg-sunken/60 px-2 py-1 text-small text-secondary"
  >
    <Icon aria-hidden className="size-3.5 shrink-0 text-accent" />
    <span className="min-w-0 truncate">{children}</span>
  </p>
)

const Dot = () => (
  <span aria-hidden className="px-1 text-disabled">
    ·
  </span>
)

/**
 * The line of the events the session heard that wait for my next message: its letter will not
 * leave alone (its run is under way, a subagent works, it is stopped, asleep, inactive, or Daive
 * woke it too often), or the automations are paused. Each event by its kind's label and target.
 */
const EventsLine = ({ session }: { readonly session: Session }) => {
  const t = useT(SessionsWebMessages)
  const words = useText()
  const kinds = useAtomValue(eventKindsValueAtom)
  const preferences = useAtomValue(preferencesAtom)
  const now = useNow()
  const letter = (session.letters ?? []).find((one) => one.from === "events")
  if (letter === undefined) return null
  const paused =
    AsyncResult.isSuccess(preferences) &&
    aloneHeldUntil(preferences.value.automations, now) !== null
  if (letter.alone && !(paused || holdsLetters(session))) return null
  const read = parseEventLetter(letter.text)
  const events = read?.events ?? []
  const count = events.length + (read?.more ?? 0)
  if (count === 0) return null
  const about = [
    ...new Set(
      events.map((event) => {
        const kind = kinds?.find((one) => one.name === event.name)
        const label = kind === undefined ? event.name : plainLine(words(kind.label))
        return event.target === "" ? label : `${label} · ${event.target}`
      }),
    ),
  ].join(", ")
  return (
    <ChipLine icon={Zap}>
      {letter.alone && paused ? t("letter.paused") : t("letter.next", { count })}
      <Dot />
      {about}
    </ChipLine>
  )
}

/**
 * The chip above the composer that says what goes to Claude with my next message: the ends of the
 * runs launched from the session that will not wake Claude (owed with my next message, or the
 * session stopped, failed or interrupted), counted, with their actions; then the events it heard
 * that wait (`EventsLine`). One line per sender. Nothing while none waits.
 */
export const ResultsChip = ({ session }: { readonly session: Session }) => {
  const t = useT(RunsWebMessages)
  const text = useText()
  const result = useAtomValue(sessionRunsAtom(session.id))
  const runs = AsyncResult.isSuccess(result)
    ? nextMessageRunsOf(result.value, holdsLetters(session))
    : []
  const labels = [...new Set(runs.map((run) => plainLine(text(run.label))))].join(", ")
  return (
    <>
      {runs.length === 0 ? null : (
        <ChipLine icon={Diamond}>
          {t("card.next", { count: runs.length })}
          <Dot />
          {labels}
        </ChipLine>
      )}
      <EventsLine session={session} />
    </>
  )
}
