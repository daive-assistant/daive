import type { ReactNode } from "react"
import { cx } from "../internal/cx.ts"
import { CopyButton } from "./CopyButton.tsx"

export interface CopyChipProps {
  /** What is copied: a branch, a SHA. */
  readonly value: string
  /** What shows, when not the value (a fork's prefix muted). */
  readonly children?: ReactNode
  /** "Copy the branch". */
  readonly label: string
  readonly title?: string | undefined
  readonly className?: string | undefined
}

/** A name to copy, v0's branch chip: mono, on a grey chip, its copy button inside. */
export const CopyChip = ({ value, children, label, title, className }: CopyChipProps) => (
  <span
    title={title}
    className={cx(
      "inline-flex h-6 max-w-full min-w-0 items-center gap-0.5 rounded-md bg-sunken pr-0.5 pl-1.5 font-mono text-mono-sm text-secondary ring-1 ring-subtle ring-inset",
      className,
    )}
  >
    <span className="truncate">{children ?? value}</span>
    <CopyButton value={value} label={label} size="sm" showSaid className="[&_button]:size-5" />
  </span>
)
