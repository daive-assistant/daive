import { X } from "lucide-react"
import { Dialog as RadixDialog } from "radix-ui"
import { type ReactNode, type RefObject, useEffect, useRef, useState } from "react"
import { type DescribedPart, useDescribe } from "../context/pagePart.ts"
import { cx } from "../internal/cx.ts"
import { useT } from "../internal/i18n.tsx"
import { ComponentsMessages } from "../messages.ts"
import { Button } from "../primitives/Button.tsx"
import { IconButton } from "../primitives/IconButton.tsx"
import { isInStaysInteractive, letStaysInteractiveBeUsed } from "./StaysInteractive.tsx"

const WIDTHS = {
  sm: "w-[400px]",
  md: "w-[560px]",
  lg: "w-[640px]",
  wide: "w-[768px]",
  xl: "w-[880px]",
} as const

export interface DialogProps {
  readonly open: boolean
  readonly onOpenChange: (open: boolean) => void
  readonly title: ReactNode
  readonly description?: ReactNode
  /** v0's tile, left of the title: the kind of what it launches or shows (a 36 px `KindIcon`). */
  readonly tile?: ReactNode
  /** 400, 560 (default), 640 (v0's 40 rem), 768 or 880 px, never wider than the window. */
  readonly size?: keyof typeof WIDTHS | undefined
  /** Buttons, right-aligned, the primary last. */
  readonly footer?: ReactNode
  /** Left of the footer's buttons: a status line ("Missing: …"). */
  readonly footerStatus?: ReactNode
  /**
   * Something typed would be lost: Esc and the close button ask first, a click outside does
   * nothing.
   */
  readonly dirty?: boolean | undefined
  /** What takes the focus when it opens (default: the first field or button). */
  readonly initialFocus?: RefObject<HTMLElement | null> | undefined
  /** The trigger, when the dialog opens from a button: it gets the focus back on close. */
  readonly trigger?: ReactNode
  /**
   * Opened by no trigger (a shortcut), what puts the focus back where it was once it closed:
   * without it, the focus is left on the page's body.
   */
  readonly returnFocus?: (() => void) | undefined
  /**
   * Esc for the body first (a field gives the focus back to its card): `true` when it used it,
   * and the dialog stays open.
   */
  readonly onEscape?: ((event: KeyboardEvent) => boolean) | undefined
  readonly children?: ReactNode
  readonly className?: string | undefined
}

/**
 * A modal dialog (Radix): focus trapped, Esc closes, a click on the scrim closes, focus returns to
 * what opened it. v0's frame: a header (an optional tile, the title, a line under it) and a footer
 * between hairlines, 16 × 20 px of padding each, the body between them scrolling. The page's
 * `StaysInteractive` layers stay visible to assistive technologies and usable while it is open,
 * and using them never closes it.
 */
export const Dialog = ({
  open,
  onOpenChange,
  title,
  description,
  tile,
  size = "md",
  footer,
  footerStatus,
  dirty = false,
  initialFocus,
  trigger,
  returnFocus,
  onEscape,
  children,
  className,
}: DialogProps) => {
  const t = useT(ComponentsMessages)
  const [confirming, setConfirming] = useState(false)
  // In the page context while it is open: its title as it shows (written: it may name a target).
  const titleElement = useRef<HTMLHeadingElement>(null)
  const described: DescribedPart | null = open
    ? {
        owner: "core",
        kind: "dialog",
        fields: {
          title: { value: typeof title === "string" ? title : null, sensitivity: "written" },
          dirty: { value: dirty, sensitivity: "technical" },
        },
      }
    : null
  useDescribe(described, () =>
    described === null
      ? null
      : {
          ...described,
          fields: {
            ...described.fields,
            title: {
              value: titleElement.current?.textContent ?? described.fields.title?.value ?? null,
              sensitivity: "written",
            },
          },
        },
  )
  // What the page marks `StaysInteractive` (a floating tool) stays usable beside the dialog.
  useEffect(() => (open ? letStaysInteractiveBeUsed() : undefined), [open])
  const close = () => {
    if (dirty) setConfirming(true)
    else onOpenChange(false)
  }
  return (
    <RadixDialog.Root
      open={open}
      onOpenChange={(next) => {
        if (next) onOpenChange(true)
        else close()
      }}
    >
      {trigger === undefined ? null : <RadixDialog.Trigger asChild>{trigger}</RadixDialog.Trigger>}
      <RadixDialog.Portal>
        <RadixDialog.Overlay
          className={cx(
            "fixed inset-0 z-50 bg-scrim backdrop-blur-[2px]",
            "data-[state=open]:animate-fade-in data-[state=closed]:animate-fade-out",
          )}
        />
        <RadixDialog.Content
          {...(description === undefined ? { "aria-describedby": undefined } : {})}
          onOpenAutoFocus={(event) => {
            if (initialFocus?.current) {
              event.preventDefault()
              // The body opens at its top, whatever it focuses first.
              initialFocus.current.focus({ preventScroll: true })
            }
          }}
          onCloseAutoFocus={(event) => {
            setConfirming(false)
            if (returnFocus !== undefined) {
              event.preventDefault()
              returnFocus()
            }
          }}
          onInteractOutside={(event) => {
            if (isInStaysInteractive(event.target)) event.preventDefault()
          }}
          onPointerDownOutside={(event) => {
            if (dirty) event.preventDefault()
          }}
          onEscapeKeyDown={(event) => {
            // Esc pressed in a layer that stays interactive is that layer's, not the dialog's.
            if (isInStaysInteractive(event.target)) {
              event.preventDefault()
              return
            }
            if (confirming) {
              event.preventDefault()
              setConfirming(false)
              return
            }
            if (onEscape?.(event) === true) event.preventDefault()
          }}
          className={cx(
            "fixed top-[12vh] left-1/2 z-50 flex max-h-[76vh] max-w-[calc(100vw-32px)] -translate-x-1/2 flex-col",
            // Its corners clip what scrolls inside (a scrollbar's end), never a shadow outside.
            "overflow-hidden rounded-2xl border border-default bg-overlay text-primary shadow-lg outline-hidden",
            "data-[state=open]:animate-dialog-in data-[state=closed]:animate-dialog-out",
            WIDTHS[size],
            className,
          )}
        >
          <header className="flex items-start gap-3 border-b border-default py-4 pr-14 pl-5">
            {tile === undefined ? null : <div className="shrink-0">{tile}</div>}
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <RadixDialog.Title
                ref={titleElement}
                className="text-title font-semibold tracking-tight text-primary"
              >
                {title}
              </RadixDialog.Title>
              {description === undefined ? null : (
                <RadixDialog.Description className="text-small text-secondary">
                  {description}
                </RadixDialog.Description>
              )}
            </div>
          </header>
          {/* No body, not an empty band, for a dialog that says it all in its header. */}
          {children === undefined || children === null || children === false ? null : (
            <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
          )}
          {confirming ? (
            <footer
              role="alert"
              className="flex items-center gap-3 rounded-b-2xl border-t border-waiting-line bg-waiting-soft px-5 py-4"
            >
              <div className="flex min-w-0 flex-1 flex-col">
                <span className="text-body font-medium text-waiting">{t("discardTitle")}</span>
                <span className="text-small text-waiting">{t("discardBody")}</span>
              </div>
              <Button variant="secondary" onClick={() => setConfirming(false)}>
                {t("keepEditing")}
              </Button>
              <Button
                variant="danger-solid"
                onClick={() => {
                  setConfirming(false)
                  onOpenChange(false)
                }}
              >
                {t("discard")}
              </Button>
            </footer>
          ) : footer === undefined && footerStatus === undefined ? null : (
            <footer className="flex items-center gap-3 rounded-b-2xl border-t border-default px-5 py-4">
              <div className="min-w-0 flex-1 text-small text-secondary">{footerStatus}</div>
              <div className="flex shrink-0 items-center gap-2">{footer}</div>
            </footer>
          )}
          {/* Last in the tab order, so that opening focuses the first field or button. */}
          <IconButton
            icon={X}
            label={t("close")}
            size="sm"
            tooltip={false}
            onClick={close}
            className="absolute top-3.5 right-4"
          />
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  )
}
