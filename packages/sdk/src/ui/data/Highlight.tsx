import { cx } from "../internal/cx.ts"
import { type Range, segmentsOf } from "./highlightRanges.ts"

export interface HighlightProps {
  readonly text: string
  /** The matched parts, `[start, end)`; in any order, overlapping or not. */
  readonly ranges: ReadonlyArray<Range>
  readonly className?: string | undefined
}

/** A text with its matched parts marked, v0's: a soft amber highlight. */
export const Highlight = ({ text, ranges, className }: HighlightProps) => (
  <span className={className}>
    {segmentsOf(text, ranges).map((segment, index) =>
      segment.match ? (
        <mark
          key={index}
          className={cx(
            "rounded-sm bg-tint-amber-line font-medium text-inherit",
            "[box-decoration-break:clone]",
          )}
        >
          {segment.text}
        </mark>
      ) : (
        <span key={index}>{segment.text}</span>
      ),
    )}
  </span>
)
