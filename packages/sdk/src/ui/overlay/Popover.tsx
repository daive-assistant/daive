import { Popover as RadixPopover } from "radix-ui"
import type { ReactElement, ReactNode } from "react"
import { cx } from "../internal/cx.ts"
import { POPOVER_SURFACE } from "./surface.ts"

export interface PopoverProps {
  /** The element that opens it (a `Button`, an `IconButton`): it must take a `ref`. */
  readonly trigger: ReactElement
  readonly children: ReactNode
  readonly open?: boolean | undefined
  readonly onOpenChange?: ((open: boolean) => void) | undefined
  readonly side?: "top" | "right" | "bottom" | "left" | undefined
  readonly align?: "start" | "center" | "end" | undefined
  /** Its width, as a utility (`w-80`); default: its content's. */
  readonly className?: string | undefined
  /** Names it when no heading inside does. */
  readonly "aria-label"?: string | undefined
  /**
   * Focus the panel itself when it opens, not its first button: a panel whose header holds icon
   * buttons does not open their tooltip at once (the bell).
   */
  readonly focusPanel?: boolean | undefined
}

/** Content anchored to a trigger: `overlay`, radius 12, `shadow-md`. Esc and a click outside close it. */
export const Popover = ({
  trigger,
  children,
  open,
  onOpenChange,
  side = "bottom",
  align = "start",
  className,
  focusPanel = false,
  ...aria
}: PopoverProps) => (
  <RadixPopover.Root
    {...(open === undefined ? {} : { open })}
    {...(onOpenChange === undefined ? {} : { onOpenChange })}
  >
    <RadixPopover.Trigger asChild>{trigger}</RadixPopover.Trigger>
    <RadixPopover.Portal>
      <RadixPopover.Content
        side={side}
        align={align}
        sideOffset={6}
        collisionPadding={8}
        tabIndex={focusPanel ? -1 : undefined}
        onOpenAutoFocus={(event) => {
          if (!focusPanel) return
          event.preventDefault()
          if (event.currentTarget instanceof HTMLElement) event.currentTarget.focus()
        }}
        aria-label={aria["aria-label"]}
        className={cx(
          POPOVER_SURFACE,
          "max-h-(--radix-popover-content-available-height) overflow-y-auto outline-hidden",
          "origin-(--radix-popover-content-transform-origin)",
          className,
        )}
      >
        {children}
      </RadixPopover.Content>
    </RadixPopover.Portal>
  </RadixPopover.Root>
)

/** Closes the popover it is in when clicked: wrap a button of the content with it. */
export const PopoverClose = RadixPopover.Close
