import { cx } from "../internal/cx.ts"
import { TINT, TINT_RING } from "../primitives/tones.ts"
import type { LucideIcon, Tint } from "../types.ts"

/**
 * v0's `NodeTile` sizes: 16 (in a meta line), 20 (a row's leading box), 24, 28 (a list's tile),
 * 32, 36 (a dialog's or a page header's tile).
 */
const BOXES = {
  16: "size-4 rounded-[4px] [&>svg]:size-2.5",
  20: "size-5 rounded-sm [&>svg]:size-3",
  24: "size-6 rounded-md [&>svg]:size-3.5",
  28: "size-7 rounded-lg [&>svg]:size-4",
  32: "size-8 rounded-lg [&>svg]:size-4",
  36: "size-9 rounded-lg [&>svg]:size-[18px]",
} as const

export interface KindIconProps {
  readonly icon: LucideIcon
  /** The kind's tint: violet for agents and workspaces, sky for scripts… */
  readonly tint: Tint
  readonly size?: keyof typeof BOXES | undefined
  /** What kind it is, for screen readers ("Merge request"). */
  readonly label: string
  /** A hint on hover (the action's description). */
  readonly title?: string | undefined
  readonly className?: string | undefined
}

/** The identity of a kind of target or action: its icon on a square of its tint (v0's tile). */
export const KindIcon = ({
  icon: Icon,
  tint,
  size = 24,
  label,
  title,
  className,
}: KindIconProps) => (
  <span
    role="img"
    aria-label={label}
    title={title}
    className={cx(
      "inline-flex shrink-0 items-center justify-center",
      size >= 28 && cx("ring-1 ring-inset", TINT_RING[tint]),
      TINT[tint],
      BOXES[size],
      className,
    )}
  >
    <Icon aria-hidden />
  </span>
)
