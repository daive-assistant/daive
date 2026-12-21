import { useAtomSet } from "@effect/atom-react"
import { useCallback, useEffect, useMemo, useRef } from "react"
import { quietAtom } from "../data/quiet.ts"
import { quietAt } from "../model/quiet.ts"

/** What the tiles tell the wall's quiet timer. */
export interface QuietControl {
  /** The tile `id`, at work, showed something new at `at` (or started to be followed). */
  readonly moved: (id: string, at: number) => void
  /** The tile `id` is no longer followed: it stopped working, or shows too little to tell. */
  readonly forget: (id: string) => void
  /** When each tile at work last showed something new, for what Follow opens. */
  readonly moves: () => ReadonlyArray<{ readonly id: string; readonly at: number }>
}

const same = (a: ReadonlyMap<string, number>, b: ReadonlyMap<string, number>): boolean =>
  a.size === b.size && [...a].every(([id, value]) => b.get(id) === value)

/**
 * Which tiles at work said nothing new for two minutes (`quiet 3m`), on one timer for the whole
 * wall, set on the nearest change (`model/quiet.ts`): never a timer per tile. What it found goes in
 * `quietAtom`, so that only a tile whose words change redraws.
 */
export const useQuiet = (): QuietControl => {
  const setQuiet = useAtomSet(quietAtom)
  const moved = useRef(new Map<string, number>())
  const shown = useRef<ReadonlyMap<string, number>>(new Map())
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  const tick = useCallback(() => {
    clearTimeout(timer.current)
    timer.current = undefined
    const now = Date.now()
    const { quiet, next } = quietAt(moved.current, now)
    if (!same(quiet, shown.current)) {
      shown.current = quiet
      setQuiet(quiet)
    }
    if (next !== null) timer.current = setTimeout(tick, Math.max(0, next - now) + 20)
  }, [setQuiet])

  useEffect(
    () => () => {
      clearTimeout(timer.current)
      setQuiet(new Map())
    },
    [setQuiet],
  )

  return useMemo(
    (): QuietControl => ({
      moved: (id, at) => {
        moved.current.set(id, at)
        // A tile that said `quiet` stops at once; any other waits for the timer already set.
        if (shown.current.has(id) || timer.current === undefined) tick()
      },
      forget: (id) => {
        if (!moved.current.delete(id)) return
        if (shown.current.has(id) || moved.current.size === 0) tick()
      },
      moves: () => [...moved.current].map(([id, at]) => ({ id, at })),
    }),
    [tick],
  )
}
