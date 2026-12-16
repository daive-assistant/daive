import { LoaderCircle } from "lucide-react"
import type { ReactNode } from "react"
import { cx } from "../internal/cx.ts"

const SIZES = { 14: "size-3.5", 16: "size-4", 20: "size-5" } as const

export interface SpinnerProps {
  readonly size?: keyof typeof SIZES
  /**
   * When the spinner stands alone, what is loading, for screen readers (`role="status"`). Inside a
   * control that already says `aria-busy`, leave it out: the spinner is then decorative.
   */
  readonly label?: ReactNode
  readonly className?: string
}

/** `LoaderCircle` turning (it pulses instead under reduced motion). */
export const Spinner = ({ size = 16, label, className }: SpinnerProps) => {
  const icon = (
    <LoaderCircle aria-hidden className={cx("shrink-0 animate-spin", SIZES[size], className)} />
  )
  if (label === undefined) return icon
  return (
    <span role="status" className="inline-flex">
      {icon}
      <span className="sr-only">{label}</span>
    </span>
  )
}
