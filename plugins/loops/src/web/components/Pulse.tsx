import { useFormatters, useT } from "@daive/sdk/i18n/react"
import { Button, linearScale, linePath, niceTicks, ScrollArea } from "@daive/sdk/ui"
import { type KeyboardEvent, useEffect, useRef, useState } from "react"
import { LoopsMessages } from "../../messages.ts"
import type { LoopView } from "../../shared/loop.ts"
import type { Until } from "../../shared/until.ts"
import {
  bestOf,
  type Column,
  columnsOf,
  curveOf,
  movedColumn,
  PULSE_PAGE,
  valueText,
  whatOf,
} from "../model/pulse.ts"
import { MarkView, useLookWord } from "./MarkView.tsx"

/** The width of a column, the curve's and its button's. */
const COLUMN = 40
/** The axis's gutter on the left, so that the columns line up with the curve. */
const GUTTER = 36
const HEIGHT = 112
const PAD = 10

/** A round's name, `Round 7` or `Rounds 3–8`. */
export const useRoundName = (): ((column: Column) => string) => {
  const t = useT(LoopsMessages)
  return (column) =>
    column.from === column.to
      ? t("round.label", { n: column.from })
      : t("rounds.range", { from: column.from, to: column.to })
}

/** The curve of the number, above the columns: a gap where it is unknown, the goal dotted. */
const Curve = ({
  columns,
  until,
}: {
  readonly columns: ReadonlyArray<Column>
  readonly until: Until
}) => {
  const t = useT(LoopsMessages)
  const f = useFormatters()
  const curve = curveOf(columns, until)
  if (curve === null) return null
  const integer = curve.values.every((value) => value === null || Number.isInteger(value))
  const ticks = niceTicks(curve.low, curve.high, 4, integer)
  const y = linearScale([ticks.min, ticks.max], [HEIGHT - PAD, PAD])
  const x = (index: number) => GUTTER + index * COLUMN + COLUMN / 2
  const points = curve.values.map((value, index) =>
    value === null ? null : ([x(index), y(value)] as const),
  )
  const width = GUTTER + columns.length * COLUMN
  const what = whatOf(until)
  const label = t("pulse.aria", {
    what: what === "" ? "" : what.charAt(0).toUpperCase() + what.slice(1),
    values: curve.values
      .map((value) => (value === null ? t("pulse.unknown") : f.number(value)))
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
      {ticks.values.map((value) => (
        <text
          key={value}
          x={GUTTER - 8}
          y={y(value)}
          textAnchor="end"
          dominantBaseline="middle"
          className="fill-current text-caption text-secondary tabular-nums"
        >
          {f.number(value)}
        </text>
      ))}
      <line
        x1={GUTTER}
        x2={width}
        y1={y(curve.goal)}
        y2={y(curve.goal)}
        strokeWidth={1}
        strokeDasharray="3 4"
        className="stroke-success-dot"
      />
      <path
        d={linePath(points)}
        fill="none"
        strokeWidth={2}
        strokeLinejoin="round"
        strokeLinecap="round"
        className="stroke-accent"
      />
      {points.map((point, index) =>
        point === null ? null : (
          <circle
            key={columns[index]?.key ?? index}
            cx={point[0]}
            cy={point[1]}
            r={3.5}
            strokeWidth={3}
            paintOrder="stroke"
            className="fill-accent stroke-raised"
          />
        ),
      )}
    </svg>
  )
}

/**
 * The pulse of a loop: one column per beat (a round, or rounds that found nothing folded in one),
 * the curve of its number above when it follows one. The columns are one tab stop: the arrows,
 * `Home` and `End` move between them, `Enter` opens the round in the list. A polite live region
 * says when a round ends, never the seconds.
 */
export const Pulse = ({
  loop,
  until,
  onPick,
}: {
  readonly loop: LoopView
  readonly until: Until | null
  readonly onPick: (column: Column) => void
}) => {
  const t = useT(LoopsMessages)
  const word = useLookWord()
  const name = useRoundName()
  const [shown, setShown] = useState(PULSE_PAGE)
  const { columns, earlier } = columnsOf(loop, shown)
  const [active, setActive] = useState<number | null>(null)
  const current = Math.min(active ?? columns.length - 1, Math.max(0, columns.length - 1))
  const buttons = useRef<Array<HTMLButtonElement | null>>([])

  // The end of a round, said once: the last ended column that was not ended before.
  const lastEnded = [...columns].reverse().find((column) => column.endedAt !== null)
  const said = useRef<string | null>(null)
  const [announce, setAnnounce] = useState("")
  useEffect(() => {
    if (lastEnded === undefined) return
    const key = `${lastEnded.key}:${lastEnded.look}`
    if (said.current !== null && said.current !== key) {
      setAnnounce(t("pulse.ended", { round: name(lastEnded), mark: word(lastEnded.look) }))
    }
    said.current = key
  }, [lastEnded, t, name, word])

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const next = movedColumn(event.key, current, columns.length)
    if (next === null) return
    event.preventDefault()
    setActive(next)
    buttons.current[next]?.focus()
  }

  const goal = until === null ? null : valueText(until, until.goal)
  const best = bestOf(loop, until)
  return (
    <div className="flex flex-col gap-2">
      {goal === null ? null : (
        <p className="text-small text-secondary">
          {best === null
            ? t("pulse.goal", { goal })
            : t("pulse.best", { best: valueText(until, best.value), goal })}
        </p>
      )}
      <ScrollArea orientation="horizontal" aria-label={t("pulse.label")}>
        <div className="flex w-max flex-col gap-1 pb-2">
          {until === null ? null : <Curve columns={columns} until={until} />}
          <div className="flex items-end" role="toolbar" aria-label={t("pulse.label")}>
            <span aria-hidden className="shrink-0" style={{ width: GUTTER }} />
            {columns.map((column, index) => {
              const value = column.value === null ? "" : valueText(until, column.value)
              return (
                <button
                  key={column.key}
                  ref={(element) => {
                    buttons.current[index] = element
                  }}
                  type="button"
                  tabIndex={index === current ? 0 : -1}
                  aria-label={t("pulse.column", {
                    round: name(column),
                    mark: word(column.look),
                    value,
                  })}
                  onFocus={() => setActive(index)}
                  onKeyDown={onKeyDown}
                  onClick={() => {
                    setActive(index)
                    onPick(column)
                  }}
                  style={{ width: COLUMN }}
                  className="flex shrink-0 flex-col items-center gap-0.5 rounded-md py-1 text-caption text-secondary tabular-nums hover:bg-hover focus-visible:outline-2 focus-visible:outline-focus"
                >
                  <MarkView look={column.look} iconOnly />
                  <span aria-hidden>
                    {column.from === column.to ? column.from : `${column.from}–${column.to}`}
                  </span>
                </button>
              )
            })}
            <span aria-hidden className="ml-3 pb-1 text-caption text-disabled">
              {t("pulse.rounds")}
            </span>
          </div>
        </div>
      </ScrollArea>
      {earlier > 0 ? (
        <span>
          <Button variant="ghost" size="sm" onClick={() => setShown(shown + PULSE_PAGE)}>
            {t("pulse.earlier")}
          </Button>
        </span>
      ) : null}
      <p className="sr-only" aria-live="polite">
        {announce}
      </p>
    </div>
  )
}
