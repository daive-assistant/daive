import { ChevronRight } from "lucide-react"
import { type ReactNode, useId, useState } from "react"
import { cx, focusRing } from "../internal/cx.ts"
import { readStored, writeStored } from "../internal/storage.ts"

export interface DisclosureProps {
  /** What it folds: "Advanced", "See the full call". */
  readonly title: ReactNode
  /** After the title, quiet: a count, a hint of what is inside. */
  readonly meta?: ReactNode
  readonly defaultOpen?: boolean | undefined
  readonly open?: boolean | undefined
  readonly onOpenChange?: ((open: boolean) => void) | undefined
  /** Remembers the open state on this machine (`daive.disclosure.<key>`). */
  readonly persistKey?: string | undefined
  readonly children: ReactNode
  readonly className?: string | undefined
}

/**
 * Something folded away for later: a button with a chevron that turns, and its content,
 * which unfolds in 180 ms (at once under reduced motion). Closed content is inert.
 */
export const Disclosure = ({
  title,
  meta,
  defaultOpen = false,
  open,
  onOpenChange,
  persistKey,
  children,
  className,
}: DisclosureProps) => {
  const id = useId()
  const storageKey = persistKey === undefined ? undefined : `daive.disclosure.${persistKey}`
  const [own, setOwn] = useState(() => {
    const stored = storageKey === undefined ? null : readStored(storageKey)
    return stored === null ? defaultOpen : stored === "1"
  })
  const shown = open ?? own
  const toggle = () => {
    const next = !shown
    if (open === undefined) setOwn(next)
    if (storageKey !== undefined) writeStored(storageKey, next ? "1" : "0")
    onOpenChange?.(next)
  }
  return (
    <div className={cx("flex flex-col", className)} data-state={shown ? "open" : "closed"}>
      <button
        type="button"
        aria-expanded={shown}
        aria-controls={id}
        onClick={toggle}
        className={cx(
          "group/disclosure -ml-1 inline-flex min-h-8 w-fit max-w-full items-center gap-1.5 rounded-md px-1 text-left",
          "text-body font-medium text-secondary transition-colors duration-fast hover:text-primary",
          "aria-expanded:text-primary",
          focusRing,
        )}
      >
        <ChevronRight
          aria-hidden
          className="size-4 shrink-0 text-tertiary transition-transform duration-base ease-out group-aria-expanded/disclosure:rotate-90"
        />
        <span className="truncate">{title}</span>
        {meta === undefined ? null : (
          <span className="truncate text-small font-normal text-tertiary">{meta}</span>
        )}
      </button>
      <div
        id={id}
        inert={!shown}
        className={cx(
          "grid transition-[grid-template-rows,opacity] duration-base ease-out",
          shown ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0",
        )}
      >
        <div className="min-h-0 overflow-hidden">
          <div className="pt-2 pb-0.5 pl-6">{children}</div>
        </div>
      </div>
    </div>
  )
}
