import { memo, useLayoutEffect, useRef } from "react"
import { cx } from "../internal/cx.ts"
import { type Formatters, useFormatters } from "../internal/i18n.tsx"
import { serverNow } from "../internal/useNow.ts"

export interface ElapsedProps {
  /** Since when it counts, epoch milliseconds. */
  readonly from: number
  /** When it stopped counting: the time it took, still. */
  readonly until?: number | null | undefined
  /** It stops where it is (the connection is lost): what it showed stays. */
  readonly frozen?: boolean | undefined
  readonly className?: string | undefined
}

/** What each `Elapsed` on the page writes, once a second. */
const writers = new Set<() => void>()
let timer: ReturnType<typeof setInterval> | undefined
let watching = false

const hidden = () => typeof document !== "undefined" && document.visibilityState === "hidden"

const tick = () => {
  for (const write of writers) write()
}

/** One timer of 1 s for the page, while something counts and the tab shows. */
const run = () => {
  const wanted = writers.size > 0 && !hidden()
  if (wanted && timer === undefined) timer = setInterval(tick, 1000)
  if (!wanted && timer !== undefined) {
    clearInterval(timer)
    timer = undefined
  }
}

const follow = (write: () => void): (() => void) => {
  if (!watching && typeof document !== "undefined") {
    watching = true
    // Back on the tab: true at once, then every second again.
    document.addEventListener("visibilitychange", () => {
      if (!hidden()) tick()
      run()
    })
  }
  writers.add(write)
  run()
  return () => {
    writers.delete(write)
    run()
  }
}

const textOf = (f: Formatters, from: number, until: number) => f.duration(Math.max(0, until - from))

/**
 * How long something went on, from `from` (the wall's time: a sleep of the machine shows as a
 * jump): one shared timer of 1 s for the page, stopped while the tab is hidden, that writes the
 * text of its node itself. It is never drawn again by the clock: the seconds move, nothing else.
 */
export const Elapsed = memo(function Elapsed({
  from,
  until = null,
  frozen = false,
  className,
}: ElapsedProps) {
  const f = useFormatters()
  const node = useRef<HTMLTimeElement>(null)
  useLayoutEffect(() => {
    const element = node.current
    if (element === null) return
    const write = () => {
      const text = textOf(f, from, until ?? serverNow())
      if (element.textContent !== text) element.textContent = text
    }
    write()
    return until !== null || frozen ? undefined : follow(write)
  }, [f, from, until, frozen])
  return <time ref={node} className={cx("whitespace-nowrap tabular-nums", className)} />
})
