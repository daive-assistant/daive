import { type ReactNode, useId } from "react"
import { cx } from "../internal/cx.ts"
import { Pill } from "../primitives/Badge.tsx"
import { TINT, TINT_RING } from "../primitives/tones.ts"
import type { LucideIcon, Tint } from "../types.ts"

const PADDINGS = { none: "", sm: "p-2", md: "p-4" } as const

export interface WidgetCardProps {
  readonly title: ReactNode
  /** In a small tile left of the title, in `tint`. */
  readonly icon?: LucideIcon | undefined
  readonly tint?: Tint | undefined
  /** A count after the title, in v0's grey pill. */
  readonly count?: number | undefined
  /** On the right of the title: a `SeeAll`, an `IconButton`. */
  readonly actions?: ReactNode
  /** Under the body, between hairlines: a status line, a button. */
  readonly footer?: ReactNode
  /** Around the body: `none` for a `List` that runs edge to edge. Default `md`. */
  readonly padding?: keyof typeof PADDINGS | undefined
  /** Its content is still read. */
  readonly busy?: boolean | undefined
  readonly children: ReactNode
  readonly className?: string | undefined
}

/**
 * A widget of a dashboard: v0's card at the height of its cell, a header (its tile, title and
 * count, its actions), the body that scrolls inside when it holds more than it shows, and an
 * optional footer. A `<section>` named by its title.
 */
export const WidgetCard = ({
  title,
  icon: Icon,
  tint = "violet",
  count,
  actions,
  footer,
  padding = "md",
  busy = false,
  children,
  className,
}: WidgetCardProps) => {
  const titleId = useId()
  return (
    <section
      aria-labelledby={titleId}
      aria-busy={busy || undefined}
      className={cx(
        "flex h-full min-h-0 min-w-0 flex-col overflow-hidden rounded-xl border border-default bg-raised shadow-xs",
        className,
      )}
    >
      <div className="flex min-h-12 shrink-0 items-center justify-between gap-3 border-b border-subtle px-4 py-2.5">
        <h2
          id={titleId}
          className="flex min-w-0 items-center gap-2 text-heading font-semibold text-primary"
        >
          {Icon === undefined ? null : (
            <span
              className={cx(
                "flex size-6 shrink-0 items-center justify-center rounded-md ring-1 ring-inset",
                TINT[tint],
                TINT_RING[tint],
              )}
            >
              <Icon aria-hidden className="size-3.5" />
            </span>
          )}
          <span className="min-w-0 truncate">{title}</span>
          {count === undefined ? null : <Pill>{count}</Pill>}
        </h2>
        {actions === undefined ? null : (
          <div className="flex shrink-0 items-center gap-2">{actions}</div>
        )}
      </div>
      <div className={cx("min-h-0 flex-1 overflow-y-auto overscroll-contain", PADDINGS[padding])}>
        {children}
      </div>
      {footer === undefined ? null : (
        <div className="flex shrink-0 items-center gap-2 border-t border-subtle px-4 py-2">
          {footer}
        </div>
      )}
    </section>
  )
}
