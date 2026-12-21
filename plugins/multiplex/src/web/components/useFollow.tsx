import type { AttentionItem } from "@daive/sdk/contracts"
import { useCallback, useEffect, useRef, useState } from "react"
import {
  DWELL,
  FOLLOW_CALM,
  type Followed,
  followedAfter,
  followNext,
  movedOf,
  needsOrder,
} from "../model/follow.ts"
import type { WallTile } from "../model/sessionTiles.ts"
import type { QuietControl } from "./useQuiet.tsx"

/** What the wall tells Follow, read when it decides. */
export interface FollowInput {
  readonly following: boolean
  readonly tiles: ReadonlyArray<WallTile> | null
  /** Who has a seat: only a seated tile can be opened. */
  readonly seats: ReadonlyArray<string | null>
  readonly items: ReadonlyArray<Pick<AttentionItem, "source">>
  /** The tile a digit is held on: its glance wins while the press lasts. */
  readonly held: string | null
  readonly quiet: QuietControl
  /** Shows `id` as a glance (`null`: none); never gives it the focus. */
  readonly show: (id: string | null) => void
}

/**
 * Follow: the wall opens one tile at a time, as a glance, by itself: what needs me, else what just
 * moved. It stops at once when I touch the mouse or the keyboard (`Following, paused`) and comes
 * back after twenty seconds of calm. It opens nothing by my hand, takes no focus, arms no button.
 * One timer, set on the nearest of the end of the pause and the end of the dwell.
 */
export const useFollow = (input: FollowInput): { readonly paused: boolean } => {
  const [paused, setPaused] = useState(false)
  const latest = useRef(input)
  latest.current = input
  const touched = useRef(0)
  const current = useRef<Followed | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const pausedRef = useRef(false)

  const step = useCallback(() => {
    clearTimeout(timer.current)
    const { following, tiles, seats, items, held, quiet, show } = latest.current
    if (!following) return
    const now = Date.now()
    const calmAt = touched.current === 0 ? 0 : touched.current + FOLLOW_CALM
    if (now < calmAt) {
      pausedRef.current = true
      setPaused(true)
      timer.current = setTimeout(step, calmAt - now + 20)
      return
    }
    pausedRef.current = false
    setPaused(false)
    const seated = new Set(seats)
    const seatedTiles = (tiles ?? []).filter((tile) => seated.has(tile.id))
    const kept = current.current
    const next = followNext({
      current: kept !== null && seatedTiles.some((tile) => tile.id === kept.id) ? kept : null,
      needs: needsOrder(seatedTiles, items),
      moved: movedOf(seatedTiles, quiet.moves()),
      now,
    })
    current.current = followedAfter(kept, next, now)
    if (held === null) show(next)
    const dueAt = current.current === null ? now + DWELL : current.current.since + DWELL
    timer.current = setTimeout(step, Math.max(dueAt - now, 500))
  }, [])

  // What the wall shows decides again; turning it off closes the glance it opened.
  const { following, tiles, seats, items, held } = input
  useEffect(() => {
    if (following) {
      step()
      return
    }
    clearTimeout(timer.current)
    current.current = null
    pausedRef.current = false
    setPaused(false)
    if (latest.current.held === null) latest.current.show(null)
  }, [following, tiles, seats, items, held, step])
  useEffect(() => () => clearTimeout(timer.current), [])

  // Touching the mouse or the keyboard stops it; the end of the calm is one timer, not a poll.
  useEffect(() => {
    if (!following) return
    const touch = () => {
      touched.current = Date.now()
      if (!pausedRef.current) step()
    }
    const onMove = (event: PointerEvent) => {
      // A layout change under a still pointer makes the browser say it moved by nothing.
      if (event.movementX !== 0 || event.movementY !== 0) touch()
    }
    window.addEventListener("pointerdown", touch, true)
    window.addEventListener("pointermove", onMove, { capture: true, passive: true })
    window.addEventListener("wheel", touch, { capture: true, passive: true })
    window.addEventListener("keydown", touch, true)
    // The key or the click that turned it on is no touch: forgotten once it is dispatched.
    const forget = setTimeout(() => {
      touched.current = 0
      step()
    }, 0)
    return () => {
      clearTimeout(forget)
      window.removeEventListener("pointerdown", touch, true)
      window.removeEventListener("pointermove", onMove, true)
      window.removeEventListener("wheel", touch, true)
      window.removeEventListener("keydown", touch, true)
    }
  }, [following, step])

  return { paused }
}
