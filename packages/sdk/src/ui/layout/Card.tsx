import type { HTMLAttributes, ReactNode } from "react"
import { cx } from "../internal/cx.ts"
import { TONE_EDGE, TONE_SOFT_BG } from "../primitives/tones.ts"
import type { Tone } from "../types.ts"

const PADDINGS = { none: "", sm: "p-3", md: "p-4" } as const

export interface CardProps extends Omit<HTMLAttributes<HTMLDivElement>, "title"> {
  readonly padding?: keyof typeof PADDINGS | undefined
  /** Reacts to hover (a card that is a link or opens something). */
  readonly interactive?: boolean | undefined
  /** A 3 px line on the left in the tone's color, and a soft header. */
  readonly tone?: Tone | undefined
  readonly header?: ReactNode
  readonly footer?: ReactNode
  readonly children?: ReactNode
}

/** A raised box, v0's card: a 1 px line, radius 12, a hairline shadow. */
export const Card = ({
  padding = "md",
  interactive = false,
  tone,
  header,
  footer,
  children,
  className,
  ...props
}: CardProps) => (
  <div
    data-tone={tone}
    className={cx(
      "relative flex min-w-0 flex-col overflow-hidden rounded-xl border border-default bg-raised shadow-xs",
      interactive &&
        "transition-[border-color,box-shadow,translate] duration-fast hover:-translate-y-0.5 hover:border-strong hover:shadow-sm",
      tone !== undefined &&
        cx("before:absolute before:inset-y-0 before:left-0 before:w-[3px]", TONE_EDGE[tone]),
      className,
    )}
    {...props}
  >
    {header === undefined ? null : (
      <div
        className={cx(
          "flex min-h-11 items-center gap-2 border-b border-subtle px-4 py-3",
          tone !== undefined && TONE_SOFT_BG[tone],
        )}
      >
        {header}
      </div>
    )}
    {children === undefined ? null : <div className={PADDINGS[padding]}>{children}</div>}
    {footer === undefined ? null : (
      <div className="flex items-center gap-2 border-t border-subtle px-4 py-2.5">{footer}</div>
    )}
  </div>
)
