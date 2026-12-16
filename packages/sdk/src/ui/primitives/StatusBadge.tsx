import type { ReactNode } from "react"
import { cx } from "../internal/cx.ts"
import { Tooltip } from "../overlay/Tooltip.tsx"
import type { LucideIcon, Tone } from "../types.ts"
import { TONE_DOT_TEXT, TONE_PILL } from "./tones.ts"

export interface StatusBadgeProps {
  readonly tone: Tone
  /** The status's icon: a status is never told by color alone. */
  readonly icon: LucideIcon
  readonly label: ReactNode
  /** The icon turns (`LoaderCircle` while something works). */
  readonly spinning?: boolean | undefined
  /** The icon alone; the label becomes its accessible name and its tooltip. */
  readonly iconOnly?: boolean | undefined
  /** A tooltip with more: "Declared by Claude, not verified". */
  readonly hint?: ReactNode
  readonly className?: string | undefined
}

/**
 * A status: tone, icon and words. The Daive-aware presets (`SessionStatusBadge`…) map an object's
 * state to these props in `@daive/sdk/web`.
 */
export const StatusBadge = ({
  tone,
  icon: Icon,
  label,
  spinning = false,
  iconOnly = false,
  hint,
  className,
}: StatusBadgeProps) => {
  if (iconOnly) {
    return (
      <Tooltip content={hint === undefined ? label : <TwoLines first={label} second={hint} />}>
        <span data-tone={tone} className={cx("inline-flex shrink-0 rounded-full", className)}>
          <Icon
            aria-hidden
            className={cx("size-4", TONE_DOT_TEXT[tone], spinning && "animate-spin")}
          />
          <span className="sr-only">
            {label}
            {hint === undefined ? null : <>. {hint}</>}
          </span>
        </span>
      </Tooltip>
    )
  }
  const badge = (
    <span
      data-tone={tone}
      className={cx(
        // v0's status pill: radius 6, the tone's soft fill and its line as an inset ring.
        "inline-flex h-5 max-w-full shrink-0 items-center gap-1 rounded-md px-1.5",
        "text-caption font-medium whitespace-nowrap ring-1 ring-inset",
        TONE_PILL[tone],
        className,
      )}
    >
      <Icon aria-hidden className={cx("size-3 shrink-0", spinning && "animate-spin")} />
      <span className="truncate">{label}</span>
      {hint === undefined ? null : <span className="sr-only">. {hint}</span>}
    </span>
  )
  return hint === undefined ? badge : <Tooltip content={hint}>{badge}</Tooltip>
}

const TwoLines = ({ first, second }: { readonly first: ReactNode; readonly second: ReactNode }) => (
  <span className="flex flex-col">
    <span>{first}</span>
    <span className="opacity-75">{second}</span>
  </span>
)
