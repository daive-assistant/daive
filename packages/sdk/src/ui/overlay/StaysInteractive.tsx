import { type ComponentPropsWithoutRef, type Ref, useLayoutEffect, useRef } from "react"
import { useMergedRefs } from "../internal/useMergedRefs.ts"

/** The marker of a layer that a modal dialog leaves reachable (a floating tool, not the page). */
export const STAYS_INTERACTIVE_ATTRIBUTE = "data-stays-interactive"

// Radix's own names (what its toast viewport uses): a modal hides everything but what carries the
// attribute, and listens for the events to follow a layer that mounts or goes while it is open.
const EXCLUDE_ATTRIBUTE = "data-radix-aria-hidden-exclude"
const EXCLUDED_MOUNT = "radix-aria-hidden-exclude-mount"
const EXCLUDED_UNMOUNT = "radix-aria-hidden-exclude-unmount"

/** Whether an event's target is inside a `StaysInteractive` layer. */
export const isInStaysInteractive = (target: EventTarget | null): boolean =>
  target instanceof Element && target.closest(`[${STAYS_INTERACTIVE_ATTRIBUTE}]`) !== null

export interface StaysInteractiveProps extends ComponentPropsWithoutRef<"div"> {
  /** The element it renders (default `div`): an `aside` for a named panel. */
  readonly as?: "div" | "aside" | "section" | undefined
  readonly ref?: Ref<HTMLElement> | undefined
}

/**
 * A layer of the page that stays usable while a modal `Dialog` is open, a floating panel beside
 * the page rather than a part of it. The dialog does not hide it from assistive technologies, a
 * press or a focus in it is never an outside interaction (the dialog stays open), its pointer
 * events and its scrolling work, and focus may move into it and back. Render it where it lives
 * (the dialog hides the page around it, not it), above the dialog's scrim (`z-[55]`: dialogs are
 * 50, popovers and tooltips 56, toasts 60).
 */
export const StaysInteractive = ({ as = "div", ref, ...props }: StaysInteractiveProps) => {
  const own = useRef<HTMLElement>(null)
  const merged = useMergedRefs<HTMLElement>(own, ref)
  // A dialog already open hid this layer's ancestors: tell it, and again when the layer goes.
  useLayoutEffect(() => {
    const element = own.current
    element?.dispatchEvent(new Event(EXCLUDED_MOUNT, { bubbles: true, composed: true }))
    return () => {
      element?.dispatchEvent(new Event(EXCLUDED_UNMOUNT, { bubbles: true, composed: true }))
    }
  }, [])
  const Tag = as as "div"
  return (
    <Tag
      {...props}
      ref={merged as Ref<HTMLDivElement>}
      {...{ [STAYS_INTERACTIVE_ATTRIBUTE]: "", [EXCLUDE_ATTRIBUTE]: "" }}
    />
  )
}

/**
 * While a modal dialog is open: lets focus move into and out of `StaysInteractive` layers (the
 * dialog's focus trap would pull it back) and lets them scroll (its scroll lock would cancel the
 * wheel). Native listeners on `window`, in the capture phase, ahead of the dialog's own; they
 * stop only these events, and only when they concern such a layer.
 */
export const letStaysInteractiveBeUsed = (): (() => void) => {
  const enter = (event: Event) => {
    if (isInStaysInteractive(event.target)) event.stopPropagation()
  }
  const leave = (event: FocusEvent) => {
    if (isInStaysInteractive(event.relatedTarget)) event.stopPropagation()
  }
  window.addEventListener("focusin", enter, true)
  window.addEventListener("focusout", leave, true)
  window.addEventListener("wheel", enter, { capture: true, passive: true })
  window.addEventListener("touchmove", enter, { capture: true, passive: true })
  return () => {
    window.removeEventListener("focusin", enter, true)
    window.removeEventListener("focusout", leave, true)
    window.removeEventListener("wheel", enter, true)
    window.removeEventListener("touchmove", enter, true)
  }
}
