import { Sparkles } from "lucide-react"
import { cx } from "../internal/cx.ts"

const SIZES = {
  sm: ["size-6 rounded-md", "size-3.5"],
  md: ["size-8 rounded-lg", "size-4"],
  lg: ["size-12 rounded-xl", "size-6"],
} as const

/** Daive's mark, v0's: a violet-to-indigo square with a sparkle. Decorative: the name is beside it. */
export const BrandMark = ({
  size = "md",
  className,
}: {
  readonly size?: keyof typeof SIZES | undefined
  readonly className?: string | undefined
}) => (
  <span
    aria-hidden
    className={cx(
      "flex shrink-0 items-center justify-center bg-linear-to-br from-brand-from to-brand-to text-primary-fg shadow-sm shadow-brand-from/30",
      SIZES[size][0],
      className,
    )}
  >
    <Sparkles className={SIZES[size][1]} />
  </span>
)
