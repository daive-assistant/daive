/**
 * A gauge as a ring, in the color of its text: a quarter at 25 %, full at 100 % and beyond. Drawn
 * for the eyes alone: what it measures is said beside it.
 */
export const Ring = ({
  share,
  thickness = 2,
  className = "size-3.5",
}: {
  /** From 0 to 1. */
  readonly share: number
  /** Of its stroke, in 14ths of its size. */
  readonly thickness?: number | undefined
  /** Its size, as a utility. */
  readonly className?: string | undefined
}) => {
  const radius = 7 - thickness / 2 - 0.5
  const length = 2 * Math.PI * radius
  const circle = { cx: 7, cy: 7, r: radius, fill: "none", strokeWidth: thickness }
  return (
    <svg aria-hidden viewBox="0 0 14 14" className={`shrink-0 -rotate-90 ${className}`}>
      <circle {...circle} className="stroke-strong" />
      <circle
        {...circle}
        stroke="currentColor"
        strokeDasharray={`${Math.min(1, share) * length} ${length}`}
        className="transition-[stroke-dasharray] duration-slow"
      />
    </svg>
  )
}
