import type { QuotaForecast, QuotaReading } from "@daive/sdk/contracts"

const MINUTE = 60_000

/** The readings a forecast is drawn on are younger than this. */
export const FORECAST_WITHIN_MS = 60 * MINUTE
/** At least this many readings… */
export const FORECAST_READINGS_AT_LEAST = 3
/** …spread over at least this long. */
export const FORECAST_SPAN_AT_LEAST_MS = 10 * MINUTE
/** A pace of this many points a minute or less fills nothing worth saying. */
export const FORECAST_SLOPE_AT_MOST = 0.05
/** Two resets of one window read this close are the same: `/usage` says it to the minute. */
const SAME_RESET_MS = 2 * MINUTE

interface Point {
  /** Minutes. */
  readonly t: number
  /** Percent. */
  readonly u: number
}

/** The slope of `points` by least squares, in points per minute; `null` under two distinct times. */
export const slopeOf = (points: ReadonlyArray<Point>): number | null => {
  if (points.length < 2) return null
  const meanT = points.reduce((sum, p) => sum + p.t, 0) / points.length
  const meanU = points.reduce((sum, p) => sum + p.u, 0) / points.length
  let num = 0
  let den = 0
  for (const p of points) {
    num += (p.t - meanT) * (p.u - meanU)
    den += (p.t - meanT) ** 2
  }
  return den === 0 ? null : num / den
}

/** When one window (`session` or `week`) fills at the pace of its readings, or `null`. */
const forecastOfWindow = (
  window: "session" | "week",
  readings: ReadonlyArray<QuotaReading>,
  now: number,
): QuotaForecast | null => {
  const points: Array<{ readonly at: number; readonly u: number; readonly resetsAt: number }> = []
  for (const reading of readings) {
    if (reading.readAt > now || now - reading.readAt > FORECAST_WITHIN_MS) continue
    const found = reading.windows.find((one) => one.kind === window)
    if (found === undefined || found.resetsAt === null) continue
    points.push({ at: reading.readAt, u: found.utilization, resetsAt: found.resetsAt })
  }
  points.sort((a, b) => a.at - b.at)
  const last = points.at(-1)
  if (last === undefined || last.resetsAt <= now || last.u >= 100) return null
  // Since the last reset: the readings of the same window as the last one.
  const since = points.filter((point) => Math.abs(point.resetsAt - last.resetsAt) <= SAME_RESET_MS)
  const first = since[0]
  if (
    first === undefined ||
    since.length < FORECAST_READINGS_AT_LEAST ||
    last.at - first.at < FORECAST_SPAN_AT_LEAST_MS
  ) {
    return null
  }
  const within = (ms: number) =>
    since
      .filter((point) => last.at - point.at <= ms)
      .map((point) => ({ t: (point.at - last.at) / MINUTE, u: point.u }))
  const slow = slopeOf(within(30 * MINUTE))
  if (slow === null || slow <= FORECAST_SLOPE_AT_MOST) return null
  const fast = slopeOf(within(15 * MINUTE)) ?? slow
  const fillAt = (slope: number) => last.at + ((100 - last.u) / slope) * MINUTE
  const at = fillAt(slow)
  if (at >= last.resetsAt) return null
  // The pace of the last 15 minutes is the other end; slowed to nothing, the range runs to the reset.
  const other = fast <= FORECAST_SLOPE_AT_MOST ? last.resetsAt : fillAt(fast)
  return {
    window,
    at,
    earliest: Math.min(other, at),
    latest: Math.min(Math.max(other, at), last.resetsAt),
    resetsAt: last.resetsAt,
  }
}

/**
 * Where the pace of the last readings leads: the window (the session's, else the week's) that fills
 * first before it resets. Its readings: at least `FORECAST_READINGS_AT_LEAST` over at least
 * `FORECAST_SPAN_AT_LEAST_MS`, younger than `FORECAST_WITHIN_MS`, since its last reset. A straight
 * line by least squares on the last 30 minutes gives the time, the one of the last 15 the other end
 * of the range. A pace of `FORECAST_SLOPE_AT_MOST` points a minute or less, or a limit after the
 * reset: `null`.
 */
export const forecastOf = (
  readings: ReadonlyArray<QuotaReading>,
  now: number,
): QuotaForecast | null => {
  const both = [forecastOfWindow("session", readings, now), forecastOfWindow("week", readings, now)]
  const found = both.filter((one): one is QuotaForecast => one !== null)
  return found.reduce<QuotaForecast | null>(
    (best, one) => (best === null || one.at < best.at ? one : best),
    null,
  )
}
