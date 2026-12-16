import { useEffect, useState } from "react"

/**
 * One shared clock for every relative time on screen: it ticks every 30 s while at least one
 * reader is mounted, so that "3 minutes ago" stays true without one timer per row.
 */
const PERIOD = 30_000
const listeners = new Set<(now: number) => void>()
let timer: ReturnType<typeof setInterval> | undefined

const subscribe = (onTick: (now: number) => void) => {
  listeners.add(onTick)
  if (timer === undefined) {
    timer = setInterval(() => {
      const now = Date.now()
      for (const listener of listeners) listener(now)
    }, PERIOD)
  }
  return () => {
    listeners.delete(onTick)
    if (listeners.size === 0 && timer !== undefined) {
      clearInterval(timer)
      timer = undefined
    }
  }
}

/** The time now, refreshed every 30 s while `live`. */
export const useNow = (live = true): number => {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => (live ? subscribe(setNow) : undefined), [live])
  return now
}
