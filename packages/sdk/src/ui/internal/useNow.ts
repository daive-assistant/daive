import { useEffect, useState } from "react"

/**
 * One shared clock for every relative time on screen: it ticks every 30 s while at least one
 * reader is mounted, so that "3 minutes ago" stays true without one timer per row.
 *
 * It says the server's time: the browser's, moved by how far the server's is ahead or behind
 * (`setNowOffset`, from its heartbeat), so that a sandbox whose clock moved on shows true
 * countdowns.
 */
const PERIOD = 30_000
/** A gap between the two clocks smaller than this is the network's, not a moved clock. */
const OFFSET_SLACK = 5_000
const listeners = new Set<(now: number) => void>()
let timer: ReturnType<typeof setInterval> | undefined
let offset = 0

/** The server's time now, as far as the browser knows it. */
export const serverNow = (): number => Date.now() + offset

/**
 * How far the server's clock is ahead of the browser's (`at - Date.now()` of its heartbeat): taken
 * beyond five seconds, zero below. Every reader is told at once when it changes.
 */
export const setNowOffset = (ms: number): void => {
  const next = Math.abs(ms) > OFFSET_SLACK ? ms : 0
  if (next === offset) return
  offset = next
  const now = serverNow()
  for (const listener of listeners) listener(now)
}

const subscribe = (onTick: (now: number) => void) => {
  listeners.add(onTick)
  if (timer === undefined) {
    timer = setInterval(() => {
      const now = serverNow()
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

/** The time now (the server's), refreshed every 30 s while `live`. */
export const useNow = (live = true): number => {
  const [now, setNow] = useState(serverNow)
  useEffect(() => (live ? subscribe(setNow) : undefined), [live])
  return now
}
