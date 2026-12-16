import { cx } from "../internal/cx.ts"
import { TONE_DOT_BG } from "../primitives/tones.ts"
import type { Tone } from "../types.ts"

export interface SegmentedProgressProps {
  /** One segment per item, in its tone (a batch: one per row, the tone of its run). */
  readonly segments: ReadonlyArray<Tone>
  /** What it measures, for screen readers: "2 of 5 done". */
  readonly label: string
  /** How many are done, for screen readers. */
  readonly done: number
  readonly className?: string | undefined
}

/**
 * A 4 px bar cut in one segment per item, each in its tone: a launch on
 * many at a glance. The tones are never the only way it is said: the page writes the counts too.
 */
export const SegmentedProgress = ({ segments, label, done, className }: SegmentedProgressProps) => (
  <span
    role="progressbar"
    aria-label={label}
    aria-valuemin={0}
    aria-valuemax={segments.length}
    aria-valuenow={done}
    className={cx("flex h-1 gap-0.5", className)}
  >
    {segments.map((tone, index) => (
      <span key={index} className={cx("h-full min-w-1 flex-1 rounded-full", TONE_DOT_BG[tone])} />
    ))}
  </span>
)
