import { isPaused, type Session, type Text } from "@daive/sdk/contracts"
import { TextView, useFormatters, useT } from "@daive/sdk/i18n/react"
import { Button, useNow } from "@daive/sdk/ui"
import { failureTextOf } from "@daive/sdk/web"
import { useAtomSet } from "@effect/atom-react"
import { Square, TimerReset } from "lucide-react"
import { useCallback, useState } from "react"
import { retryPausedTurnAtom } from "../../data/sessions.ts"
import { SessionsWebMessages } from "../../messages.ts"
import { pausedUntilOf } from "../../model/sessionsModel.ts"

const DAY_MS = 24 * 3_600_000

/**
 * "Try now": sends the paused turn of the session `id` before the limit resets. It gives back why
 * it did not go (no place for its process), `null` when it did; refused again by Claude, the turn
 * stays paused.
 */
export const useRetryPausedTurn = (id: string | undefined) => {
  const retry = useAtomSet(retryPausedTurnAtom, { mode: "promiseExit" })
  return useCallback(
    async (): Promise<Text | null> =>
      id === undefined ? null : failureTextOf(await retry({ payload: { id } })),
    [id, retry],
  )
}

/**
 * Above the queued messages of the composer: Claude's usage limit is reached, the turn waits
 * for it to reset and goes on by itself. "Try now" sends it at once; "Stop" ends it, as it ends a
 * turn. The countdown is for the eyes: the time is what a screen reader reads.
 */
export const PauseBanner = ({
  session,
  onTryNow,
  onStop,
  busy,
}: {
  readonly session: Pick<Session, "status" | "pause">
  readonly onTryNow: () => Promise<Text | null>
  readonly onStop: () => void
  /** A stop or a send of the composer is under way. */
  readonly busy: boolean
}) => {
  const t = useT(SessionsWebMessages)
  const f = useFormatters()
  const now = useNow()
  const [trying, setTrying] = useState(false)
  const [error, setError] = useState<Text | null>(null)
  const until = isPaused(session) ? pausedUntilOf(session) : null
  if (until === null) return null
  // Beyond a day (a week's limit) the date comes with the time.
  const time = until - now > DAY_MS ? f.dateTime(until) : f.time(until)
  const left = until - now
  const tryNow = async () => {
    if (trying) return
    setTrying(true)
    setError(await onTryNow())
    setTrying(false)
  }
  return (
    <div
      role="status"
      className="flex flex-col gap-1.5 rounded-lg bg-sunken/60 px-2.5 py-2 text-small"
    >
      <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5">
        <p className="flex min-w-0 flex-1 items-center gap-1.5 text-secondary">
          <TimerReset aria-hidden className="size-3.5 shrink-0" />
          <span className="min-w-0">
            {t("pauseLimit", { time })}
            {left > 0 ? (
              <span aria-hidden>{t("pauseIn", { duration: f.duration(left) })}</span>
            ) : null}
            .
          </span>
        </p>
        <div className="flex shrink-0 items-center gap-1.5">
          <Button
            size="sm"
            variant="secondary"
            pending={trying}
            shortcut="Mod+Alt+Enter"
            showShortcut
            onClick={() => void tryNow()}
          >
            {t("pauseTryNow")}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            icon={Square}
            disabled={busy}
            shortcut="Escape"
            showShortcut
            onClick={onStop}
          >
            {t("pauseStop")}
          </Button>
        </div>
      </div>
      {error === null ? null : (
        <p role="alert" className="text-danger">
          <TextView text={error} />
        </p>
      )}
    </div>
  )
}
