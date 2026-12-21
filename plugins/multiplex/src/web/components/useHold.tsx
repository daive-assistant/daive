import { useCallback, useEffect, useMemo, useRef } from "react"
import { FREE, type Hold, type HoldEvent, hold, isHeld, releaseOf } from "../model/hold.ts"

/** What a press on the wall does, told by `useHold`. */
export interface HoldHandlers {
  /** A press starts on the tile `id`: it opens at once, as a glance. */
  readonly start: (id: string) => void
  /**
   * The press on `id` ended: `kept` (typed, or `Enter` came during it: it stays open, its field
   * takes the cursor), `back` (held, or lost: the wall as it was before, the focus included).
   * `enter`: `Enter` came during it.
   */
  readonly end: (id: string, how: "kept" | "back", enter: boolean) => void
  /**
   * `Enter` came during the press on `id`: `true` lets the key through to what has the focus (the
   * real `Allow` of a simple request, which it presses), `false` keeps it from anything else.
   */
  readonly enter: (id: string) => boolean
}

/** What starts and ends the presses of the wall. */
export interface HoldControl {
  /** A digit (from the shortcut's `run`) or `Space` on a tile goes down on `id`. */
  readonly down: (id: string, by: "digit" | "space") => void
  /** The digit's press ended (`onRelease` of the shortcut): its key came up, or it was lost. */
  readonly release: (lost: boolean) => void
}

/** The physical digits, the top row's and the keypad's: a second one during a press is ignored. */
const isDigit = (code: string): boolean => /^(Digit|Numpad)[0-9]$/.test(code)

const now = () => (typeof performance === "undefined" ? Date.now() : performance.now())

/**
 * The presses of the wall's digits and of `Space` on a tile, through the pure machine of
 * `model/hold.ts`. While a key is held, a second digit and the key repeating are swallowed (no
 * field writes `5555`), `Enter` keeps the tile, and losing the window or the page is a long
 * release. The digits' own release comes from their shortcut's `onRelease`; `Space`'s from its key.
 * `Enter` reaches the focused element only when `enter` says so: the real `Allow` it presses.
 */
export const useHold = (handlers: HoldHandlers): HoldControl => {
  const told = useRef(handlers)
  told.current = handlers
  const state = useRef<Hold>(FREE)
  const target = useRef<{ readonly id: string; readonly by: "digit" | "space" } | null>(null)

  const step = useCallback((event: HoldEvent) => {
    const before = state.current
    const at = now()
    const end = releaseOf(before, event, at)
    state.current = hold(before, event, at)
    const on = target.current
    if (end === null || on === null || !isHeld(before)) return
    target.current = null
    told.current.end(on.id, end, before.enter)
  }, [])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!isHeld(state.current)) return
      const by = target.current?.by
      // `⌥` may still be down: a press made with `⌥` + digit ends when `⌥` comes up.
      const plain = !event.metaKey && !event.ctrlKey && !event.shiftKey
      if (event.key === "Enter" && plain && !event.repeat) {
        const on = target.current
        if (on === null || !told.current.enter(on.id)) {
          event.preventDefault()
          event.stopPropagation()
        }
        step("enter")
        return
      }
      if (isDigit(event.code) || (by === "space" && event.code === "Space")) {
        // The key repeating, or a second digit: nothing happens, nothing is typed.
        event.preventDefault()
        event.stopPropagation()
      }
    }
    const onKeyUp = (event: KeyboardEvent) => {
      if (target.current?.by === "space" && event.code === "Space") step("up")
    }
    const onLost = () => step("lost")
    const onVisibility = () => {
      if (document.visibilityState === "hidden") step("lost")
    }
    // Capture, on the window: before the shortcuts and before what has the focus.
    window.addEventListener("keydown", onKeyDown, true)
    window.addEventListener("keyup", onKeyUp, true)
    window.addEventListener("blur", onLost)
    document.addEventListener("visibilitychange", onVisibility)
    return () => {
      window.removeEventListener("keydown", onKeyDown, true)
      window.removeEventListener("keyup", onKeyUp, true)
      window.removeEventListener("blur", onLost)
      document.removeEventListener("visibilitychange", onVisibility)
      step("lost")
    }
  }, [step])

  return useMemo(
    (): HoldControl => ({
      down: (id, by) => {
        if (isHeld(state.current)) return
        state.current = hold(state.current, "down", now())
        target.current = { id, by }
        told.current.start(id)
      },
      release: (lost) => {
        if (target.current?.by === "digit") step(lost ? "lost" : "up")
      },
    }),
    [step],
  )
}
