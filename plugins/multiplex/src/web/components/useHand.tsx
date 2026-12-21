import { type RefObject, useEffect, useRef } from "react"
import { type Hand, IDLE_HAND } from "../model/calm.ts"

/** Whether `target` is a field I type in. */
const isField = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement &&
  (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))

/**
 * What my hand does on the wall (`Hand`), filled by listeners of its container: a `ref`, never a
 * state, so that moving the mouse redraws nothing. `changed` is told when a press or the typing
 * ends, so that the page sets its one timer on the end of the calm.
 */
export const useHand = (
  container: RefObject<HTMLElement | null>,
  changed: () => void,
): RefObject<Hand> => {
  const hand = useRef<Hand>(IDLE_HAND)
  const told = useRef(changed)
  told.current = changed
  useEffect(() => {
    const element = container.current
    if (element === null) return
    const set = (next: Partial<Hand>, tell = false) => {
      hand.current = { ...hand.current, ...next, movedAt: Date.now() }
      if (tell) told.current()
    }
    const onPointerDown = () => set({ pressed: true })
    const onPointerUp = () => set({ pressed: false }, true)
    const onMove = () => set({})
    const onKeyDown = () => set({ pressed: true })
    const onKeyUp = () => set({ pressed: false }, true)
    const onFocusIn = (event: FocusEvent) => set({ typing: isField(event.target) })
    const onFocusOut = () => set({ typing: false }, true)
    const onLeave = () => set({ pressed: false }, true)
    element.addEventListener("pointerdown", onPointerDown)
    element.addEventListener("pointermove", onMove, { passive: true })
    element.addEventListener("wheel", onMove, { passive: true })
    element.addEventListener("keydown", onKeyDown)
    element.addEventListener("focusin", onFocusIn)
    element.addEventListener("focusout", onFocusOut)
    element.addEventListener("pointerleave", onLeave)
    // A press may end outside the wall, or in another window.
    window.addEventListener("pointerup", onPointerUp)
    window.addEventListener("keyup", onKeyUp)
    window.addEventListener("blur", onLeave)
    return () => {
      element.removeEventListener("pointerdown", onPointerDown)
      element.removeEventListener("pointermove", onMove)
      element.removeEventListener("wheel", onMove)
      element.removeEventListener("keydown", onKeyDown)
      element.removeEventListener("focusin", onFocusIn)
      element.removeEventListener("focusout", onFocusOut)
      element.removeEventListener("pointerleave", onLeave)
      window.removeEventListener("pointerup", onPointerUp)
      window.removeEventListener("keyup", onKeyUp)
      window.removeEventListener("blur", onLeave)
    }
  }, [container])
  return hand
}
