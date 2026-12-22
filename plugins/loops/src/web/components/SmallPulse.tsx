import { useFormatters, useT } from "@daive/sdk/i18n/react"
import { linearScale, linePath } from "@daive/sdk/ui"
import { LoopsMessages } from "../../messages.ts"
import type { LoopView } from "../../shared/loop.ts"
import type { Until } from "../../shared/until.ts"
import { type Column, columnsOf, curveOf, type Look, whatOf } from "../model/pulse.ts"
import { useLookWord } from "./MarkView.tsx"

/** The last rounds a line of the list draws. */
const SHOWN = 24
const STEP = 10
const HEIGHT = 32
const PAD = 5

/** The color of a round's dot; its picture has a name in words, it is never told by color alone. */
const DOTS: Readonly<Record<Look, string>> = {
  start: "fill-neutral-dot",
  better: "fill-success-dot",
  same: "fill-neutral-dot",
  worse: "fill-warning-dot",
  nothing: "fill-neutral-line",
  did: "fill-success-dot",
  waits: "fill-info-dot",
  failed: "fill-danger-dot",
  done: "fill-success-dot",
  working: "fill-working-dot",
  newTack: "fill-working-dot",
}

const yOf = (columns: ReadonlyArray<Column>, until: Until | null) => {
  const curve = curveOf(columns, until)
  if (curve === null || curve.low === curve.high) return { curve, y: () => HEIGHT / 2 }
  return { curve, y: linearScale([curve.low, curve.high], [HEIGHT - PAD, PAD]) }
}

/**
 * The pulse of a loop on its line: a dot per round at the height of its number, the goal dotted
 * under them; on one line for a loop that follows no number. A picture, nothing to press: the
 * run's page has the whole one (`Pulse`).
 */
export const SmallPulse = ({
  loop,
  until,
}: {
  readonly loop: LoopView
  readonly until: Until | null
}) => {
  const t = useT(LoopsMessages)
  const f = useFormatters()
  const word = useLookWord()
  const { columns } = columnsOf(loop, SHOWN)
  if (columns.length === 0) return null
  const { curve, y } = yOf(columns, until)
  const x = (index: number) => PAD + index * STEP
  const width = PAD * 2 + (columns.length - 1) * STEP
  const points = columns.map((column, index) =>
    column.value === null || curve === null ? null : ([x(index), y(column.value)] as const),
  )
  const what = until === null ? "" : whatOf(until)
  const label = t("pulse.aria", {
    what: what === "" ? t("pulse.label") : what.charAt(0).toUpperCase() + what.slice(1),
    values: columns
      .map((column) => (column.value === null ? word(column.look) : f.number(column.value)))
      .join(", "),
  })
  return (
    <svg
      role="img"
      aria-label={label}
      width={width}
      height={HEIGHT}
      viewBox={`0 0 ${width} ${HEIGHT}`}
      className="block shrink-0 overflow-visible"
    >
      {curve === null ? null : (
        <line
          x1={0}
          x2={width}
          y1={y(curve.goal)}
          y2={y(curve.goal)}
          strokeWidth={1}
          strokeDasharray="2 3"
          className="stroke-success-dot"
        />
      )}
      <path
        d={linePath(points)}
        fill="none"
        strokeWidth={1.5}
        strokeLinejoin="round"
        className="stroke-strong"
      />
      {columns.map((column, index) => (
        <circle
          key={column.key}
          cx={x(index)}
          cy={points[index]?.[1] ?? (curve === null ? HEIGHT / 2 : HEIGHT - PAD)}
          r={2.75}
          className={DOTS[column.look]}
        />
      ))}
    </svg>
  )
}
