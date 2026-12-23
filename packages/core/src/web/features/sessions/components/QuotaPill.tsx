import { reachedOf } from "@daive/sdk/contracts"
import { useFormatters, useT } from "@daive/sdk/i18n/react"
import { Badge, Tooltip, useNow } from "@daive/sdk/ui"
import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { TimerReset } from "lucide-react"
import { sessionsAtom } from "../data/sessions.ts"
import { SessionsWebMessages } from "../messages.ts"

const DAY_MS = 24 * 3_600_000

/**
 * Until when Claude's usage limit refuses, and how many turns wait for it, from the sessions whose
 * turn waits (`reachedOf`: never from a number alone); `null` while none does.
 */
export const useQuotaReached = (): { readonly until: number; readonly paused: number } | null => {
  const now = useNow()
  const sessions = useAtomValue(sessionsAtom)
  return AsyncResult.isSuccess(sessions) ? reachedOf(sessions.value, now) : null
}

/**
 * What shows beside the ring of my quotas once Claude's usage limit is reached: "Limit reached ·
 * back at 4:10 PM". The icon and the words say it: it is not told by color alone.
 */
export const QuotaPill = ({
  reached,
}: {
  readonly reached: { readonly until: number; readonly paused: number }
}) => {
  const t = useT(SessionsWebMessages)
  const f = useFormatters()
  // Beyond a day (a week's limit) the date comes with the time.
  const time =
    reached.until - Date.now() > DAY_MS ? f.dateTime(reached.until) : f.time(reached.until)
  return (
    <Tooltip
      side="bottom"
      align="end"
      content={t("quotaReachedLong", { time, count: reached.paused })}
    >
      <span className="min-w-0">
        <Badge tone="danger" icon={TimerReset}>
          {t("quotaReached", { time })}
        </Badge>
      </span>
    </Tooltip>
  )
}
