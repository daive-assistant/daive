import { PRESENCE_DAYS, PRESENCE_SPANS, type Span } from "@daive/sdk/contracts"

/** A look this soon after the one before goes on the same span. */
export const SAME_SPAN_MS = 90_000

const DAY = 24 * 60 * 60 * 1000

/** A look of the clock: when, and the look before it in this process (`null` on its first). */
export interface PresenceLook {
  readonly now: number
  readonly before: number | null
}

/**
 * The spans of presence after a look, pure: a look that comes less than 90 s after the one before
 * in this process extends the current span to it; any other opens a new one, `asleep` when the
 * process looked before (the machine slept), `off` on its first look (Daive was not running),
 * `null` for the very first span known. Then only the spans of the last `PRESENCE_DAYS` days are
 * kept, `PRESENCE_SPANS` at most, the newest. `opened`: a new span began.
 */
export const presenceAfterLook = (
  spans: ReadonlyArray<Span>,
  look: PresenceLook,
): { readonly spans: ReadonlyArray<Span>; readonly opened: boolean } => {
  const { now, before } = look
  const current = spans.at(-1)
  const extending =
    current !== undefined && before !== null && now >= before && now - before < SAME_SPAN_MS
  const next: Array<Span> = extending
    ? [...spans.slice(0, -1), { ...current, to: Math.max(current.to, now) }]
    : [
        ...spans,
        {
          from: now,
          to: now,
          after: spans.length === 0 ? null : before === null ? "off" : "asleep",
        },
      ]
  const recent = next.filter((span) => span.to >= now - PRESENCE_DAYS * DAY)
  return { spans: recent.slice(-PRESENCE_SPANS), opened: !extending }
}

/** The spans of the last `days` days at `now`, the oldest first. Pure. */
export const presenceWithin = (
  spans: ReadonlyArray<Span>,
  days: number,
  now: number,
): ReadonlyArray<Span> => spans.filter((span) => span.to >= now - days * DAY)
