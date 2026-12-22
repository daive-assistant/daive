import { useFormatters, useT } from "@daive/sdk/i18n/react"
import { ScheduleMessages } from "../../messages.ts"
import { clockOf } from "./time.ts"
import type { ScheduleWorld } from "./world.ts"

/** The next times, a line each: the day, the time, how far the first one is. */
export const NextTimes = ({
  times,
  world,
  silent = false,
}: {
  readonly times: ReadonlyArray<number>
  readonly world: ScheduleWorld
  /** It rings nothing on this machine for now: off, paused or broken. */
  readonly silent?: boolean
}) => {
  const t = useT(ScheduleMessages)
  const f = useFormatters()
  if (times.length === 0) {
    return <p className="text-small text-secondary">{t(silent ? "when.silent" : "when.noNext")}</p>
  }
  return (
    <ol aria-label={t("when.nextTimes")} className="flex flex-col gap-1.5">
      {times.map((at) => (
        <li key={at} className="flex min-w-0 items-baseline gap-3 text-small tabular-nums">
          <span className="min-w-0 flex-1 truncate text-primary">{f.longDate(at)}</span>
          <span className="shrink-0 text-primary">{clockOf(at, world)}</span>
          <span className="w-24 shrink-0 text-right text-tertiary">
            {f.distance(at, world.now)}
          </span>
        </li>
      ))}
    </ol>
  )
}
