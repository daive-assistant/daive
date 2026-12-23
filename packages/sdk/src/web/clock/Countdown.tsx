import { useEffect, useState } from "react"
import type { Text } from "../../contracts/index.ts"
import { useText } from "../../i18n/react.tsx"
import { serverNow, useNow } from "../../ui/index.ts"
import { SdkWebMessages } from "../messages.ts"

const SECOND = 1000
const MINUTE = 60 * SECOND
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR
/** Under this, a countdown says seconds and is redrawn every second. */
const SECONDS_UNDER = 2 * MINUTE

/**
 * How far `at` is from `now`, in words: "in 45 s" under two minutes, "in 33 min", "in 2 h 5 min",
 * "in 3 days", "now" once it came. Minutes are rounded up, so that "in 1 min" never shows when the
 * moment came. Pure.
 */
export const countdownTextOf = (at: number, now: number): Text => {
  const left = at - now
  if (left <= 0) return SdkWebMessages.text("countdown.now")
  if (left < SECONDS_UNDER) {
    return SdkWebMessages.text("countdown.seconds", { seconds: Math.ceil(left / SECOND) })
  }
  const minutes = Math.ceil(left / MINUTE)
  if (minutes < 60) return SdkWebMessages.text("countdown.minutes", { minutes })
  if (left < 2 * DAY) {
    return SdkWebMessages.text("countdown.hours", {
      hours: Math.floor(minutes / 60),
      minutes: minutes % 60,
    })
  }
  return SdkWebMessages.text("countdown.days", { days: Math.round(left / DAY) })
}

/**
 * When a countdown to `at` must be drawn again after `now`: every second under two minutes, else
 * when its minute changes. `null` once the moment came: it no longer moves. Pure.
 */
export const countdownNextDrawOf = (at: number, now: number): number | null => {
  const left = at - now
  if (left <= 0) return null
  // The text changes when what is left, rounded up, drops by one: just past a whole unit left.
  if (left <= SECONDS_UNDER) return ((left - 1) % SECOND) + 1
  return Math.min(((left - 1) % MINUTE) + 1, left - SECONDS_UNDER)
}

/**
 * The time now, for what counts down to `at` (epoch ms, the server's clock): told again each time a
 * countdown to it moves, and every 30 s as `useNow` without one.
 */
export const useNowUntil = (at: number | null): number => {
  // The shared clock: a moved offset (a sandbox's clock) redraws it at once.
  const shared = useNow()
  const [own, setOwn] = useState(serverNow)
  const now = Math.max(own, shared)
  useEffect(() => {
    const wait = at === null ? null : countdownNextDrawOf(at, now)
    if (wait === null) return
    const timer = setTimeout(() => setOwn(serverNow()), wait)
    return () => clearTimeout(timer)
  }, [at, now])
  return now
}

/**
 * "in 33 min", up to `at` (epoch ms, the server's clock): redrawn alone, each minute, each second
 * under two minutes, never its parent. A screen reader reads the fixed time, never the distance.
 */
export const Countdown = ({
  at,
  className,
}: {
  readonly at: number
  readonly className?: string | undefined
}) => {
  const text = useText()
  const now = useNowUntil(at)
  return (
    <span className={className}>
      <span aria-hidden className="tabular-nums">
        {text(countdownTextOf(at, now))}
      </span>
      <span className="sr-only">{text(SdkWebMessages.text("countdown.at", { at }))}</span>
    </span>
  )
}
