import type { ReactNode } from "react"
import { cx } from "../internal/cx.ts"

export interface KeyValueGridItem {
  readonly key: string
  /** The value as text: shown in mono, cut to one line, whole in its tooltip. */
  readonly value: string
  /** Right next to the value: where it came from ("← team/api!42 · source_branch"). */
  readonly source?: ReactNode
}

export interface KeyValueGridProps {
  readonly items: ReadonlyArray<KeyValueGridItem>
  /** v0's colors: violet names for inputs, emerald for outputs. */
  readonly tone?: "input" | "output" | undefined
  readonly "aria-label"?: string | undefined
  readonly className?: string | undefined
}

/**
 * v0's inputs and outputs grid: the name in color and mono, the value in mono on one line, the
 * source right after it.
 */
export const KeyValueGrid = ({ items, tone = "input", className, ...aria }: KeyValueGridProps) => (
  <dl
    aria-label={aria["aria-label"]}
    className={cx(
      "grid grid-cols-[max-content_minmax(0,1fr)] items-baseline gap-x-4 gap-y-1.5 font-mono text-mono-sm",
      className,
    )}
  >
    {items.map((item) => (
      <div key={item.key} className="contents">
        <dt className={tone === "input" ? "text-accent" : "text-success"}>{item.key}</dt>
        <dd className="flex min-w-0 items-baseline gap-2">
          <span title={item.value} className="min-w-0 truncate text-primary">
            {item.value}
          </span>
          {item.source === undefined ? null : (
            <span className="shrink-0 font-sans text-small text-tertiary">{item.source}</span>
          )}
        </dd>
      </div>
    ))}
  </dl>
)
