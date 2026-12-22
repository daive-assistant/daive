import { cx } from "../internal/cx.ts"

const SIZES = {
  sm: "size-6 rounded-md",
  md: "size-8 rounded-lg",
  lg: "size-12 rounded-xl",
} as const

/**
 * Daive's mark: a violet-to-indigo square with a "D" that has a face, two strokes for the eyes and
 * one for the mouth. Decorative: the name is beside it. The same drawing is the tab's icon
 * (`packages/core/src/web/index.html`) and the website's (`website/public/favicon.svg`).
 */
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
      "block shrink-0 bg-linear-to-br from-brand-from to-brand-to text-primary-fg shadow-sm shadow-brand-from/30",
      SIZES[size],
      className,
    )}
  >
    <svg
      aria-hidden="true"
      viewBox="0 0 32 32"
      className="size-full"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M7.5 6H15a10 10 0 0 1 0 20H7.5z" strokeWidth="3" />
      <path d="M12.75 11.5v3M18.25 11.5v3M12.25 18.75q3.25 2.75 6.5 0" strokeWidth="2.25" />
    </svg>
  </span>
)
