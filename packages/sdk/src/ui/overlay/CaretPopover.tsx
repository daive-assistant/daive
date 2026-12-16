import { Popover as RadixPopover } from "radix-ui"
import { type ReactNode, type RefObject, useMemo } from "react"
import { cx } from "../internal/cx.ts"
import { POPOVER_SURFACE } from "./surface.ts"

/** The styles a mirror copies so that its text wraps as the field's does. */
const MIRRORED = [
  "boxSizing",
  "width",
  "borderTopWidth",
  "borderRightWidth",
  "borderBottomWidth",
  "borderLeftWidth",
  "paddingTop",
  "paddingRight",
  "paddingBottom",
  "paddingLeft",
  "fontFamily",
  "fontSize",
  "fontWeight",
  "fontStyle",
  "letterSpacing",
  "lineHeight",
  "textTransform",
  "wordSpacing",
  "tabSize",
] as const

/**
 * Where the character `position` of a text field is on screen, one line high: a hidden copy of
 * the field, its text up to there, then a mark whose box is measured. Falls back to the field's
 * own box where nothing is laid out (a test).
 */
export const caretRect = (field: HTMLTextAreaElement | HTMLInputElement, position: number) => {
  const box = field.getBoundingClientRect()
  const style = window.getComputedStyle(field)
  const mirror = document.createElement("div")
  for (const name of MIRRORED) mirror.style[name] = style[name]
  mirror.style.position = "absolute"
  mirror.style.visibility = "hidden"
  mirror.style.top = "0"
  mirror.style.left = "-9999px"
  mirror.style.overflow = "hidden"
  mirror.style.whiteSpace = field instanceof HTMLTextAreaElement ? "pre-wrap" : "pre"
  mirror.style.overflowWrap = "break-word"
  mirror.textContent = field.value.slice(0, position)
  const mark = document.createElement("span")
  mark.textContent = "​"
  mirror.appendChild(mark)
  document.body.appendChild(mirror)
  const top = mark.offsetTop - field.scrollTop
  const left = mark.offsetLeft - field.scrollLeft
  const line = mark.offsetHeight || Number.parseFloat(style.lineHeight) || 20
  mirror.remove()
  const x = Math.min(box.left + left, box.right)
  const y = Math.min(Math.max(box.top + top, box.top), box.bottom - line)
  return DOMRect.fromRect({ x, y, width: 0, height: line })
}

export interface CaretPopoverProps {
  /** Shown while true; the field keeps the focus, and typing goes on in it. */
  readonly open: boolean
  /** Asked to close: Escape, a click outside both the list and the field. */
  readonly onClose: () => void
  /** The field it completes. */
  readonly field: RefObject<HTMLTextAreaElement | HTMLInputElement | null>
  /** The character it stands under: the start of the word being completed. */
  readonly position: number
  readonly children: ReactNode
  /** Its width, as a utility (`w-96`). */
  readonly className?: string | undefined
  readonly "aria-label"?: string | undefined
}

/**
 * A list that completes what is typed in a text field (`@` then a word), under the word being
 * typed: it never takes the focus (the field keeps the arrows, Enter and Escape and hands them
 * over), turns above the word when there is no room below, and closes on Escape or a click
 * elsewhere. Above a dialog, its Escape closes it alone.
 */
export const CaretPopover = ({
  open,
  onClose,
  field,
  position,
  children,
  className,
  ...aria
}: CaretPopoverProps) => {
  // Measured when Radix places it: as the word moves, a new anchor places it again.
  const anchor = useMemo(
    () => ({
      current: {
        getBoundingClientRect: () =>
          field.current === null
            ? DOMRect.fromRect({ x: 0, y: 0, width: 0, height: 0 })
            : caretRect(field.current, position),
      },
    }),
    [field, position],
  )
  const fromField = (target: EventTarget | null) =>
    target instanceof Node && field.current !== null && field.current.contains(target)
  return (
    <RadixPopover.Root open={open} onOpenChange={(next) => (next ? undefined : onClose())}>
      <RadixPopover.Anchor virtualRef={anchor} />
      <RadixPopover.Portal>
        <RadixPopover.Content
          side="bottom"
          align="start"
          sideOffset={4}
          collisionPadding={8}
          onOpenAutoFocus={(event) => event.preventDefault()}
          onCloseAutoFocus={(event) => event.preventDefault()}
          // A click in the field moves the caret: the field says whether the list stays.
          onPointerDownOutside={(event) => {
            if (fromField(event.target)) event.preventDefault()
          }}
          onFocusOutside={(event) => {
            if (fromField(event.target)) event.preventDefault()
          }}
          // A row is chosen with the mouse without taking the focus from the field.
          onMouseDown={(event) => event.preventDefault()}
          aria-label={aria["aria-label"]}
          className={cx(
            POPOVER_SURFACE,
            "flex max-h-[min(20rem,var(--radix-popover-content-available-height))] flex-col outline-hidden",
            "origin-(--radix-popover-content-transform-origin)",
            className,
          )}
        >
          {children}
        </RadixPopover.Content>
      </RadixPopover.Portal>
    </RadixPopover.Root>
  )
}
