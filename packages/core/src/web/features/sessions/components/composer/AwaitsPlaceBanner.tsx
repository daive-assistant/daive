import type { Session, Text } from "@daive/sdk/contracts"
import { TextView, useT } from "@daive/sdk/i18n/react"
import { Button } from "@daive/sdk/ui"
import { failureTextOf } from "@daive/sdk/web"
import { useAtomSet } from "@effect/atom-react"
import { Hourglass } from "lucide-react"
import { useCallback, useState } from "react"
import { releaseQueueAtom } from "../../data/sessions.ts"
import { SessionsWebMessages } from "../../messages.ts"

/**
 * Start now: the first message of the session `id` that waits for a place leaves at once, past the
 * places. It gives back why it did not go, `null` when it did.
 */
export const useStartNow = (id: string | undefined) => {
  const release = useAtomSet(releaseQueueAtom, { mode: "promiseExit" })
  return useCallback(
    async (): Promise<Text | null> =>
      id === undefined ? null : failureTextOf(await release({ payload: { id, start: true } })),
    [id, release],
  )
}

/**
 * Above the queued messages of the composer: as many sessions work as I allow, and the next turn
 * waits for one of them to finish. "Start now" sends it at once.
 */
export const AwaitsPlaceBanner = ({
  session,
  onStartNow,
}: {
  readonly session: Pick<Session, "awaitsPlace">
  readonly onStartNow: () => Promise<Text | null>
}) => {
  const t = useT(SessionsWebMessages)
  const [starting, setStarting] = useState(false)
  const [error, setError] = useState<Text | null>(null)
  const awaits = session.awaitsPlace ?? null
  if (awaits === null) return null
  const startNow = async () => {
    if (starting) return
    setStarting(true)
    setError(await onStartNow())
    setStarting(false)
  }
  return (
    <div
      role="status"
      className="flex flex-col gap-1.5 rounded-lg bg-sunken/60 px-2.5 py-2 text-small"
    >
      <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5">
        <p className="flex min-w-0 flex-1 items-center gap-1.5 text-secondary">
          <Hourglass aria-hidden className="size-3.5 shrink-0" />
          <span className="min-w-0">{t("awaitsPlace", { working: awaits.working })}</span>
        </p>
        <Button size="sm" variant="secondary" pending={starting} onClick={() => void startNow()}>
          {t("awaitsPlaceStart")}
        </Button>
      </div>
      {error === null ? null : (
        <p role="alert" className="text-danger">
          <TextView text={error} />
        </p>
      )}
    </div>
  )
}
