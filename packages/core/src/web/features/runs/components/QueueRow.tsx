import type { HoldReason, RunSummary } from "@daive/sdk/contracts"
import { literal } from "@daive/sdk/i18n"
import { TextView, useText } from "@daive/sdk/i18n/react"
import { Row, Tooltip } from "@daive/sdk/ui"
import { hrefOf, StateMark, type StateMarkProps } from "@daive/sdk/web"
import type { ReactNode } from "react"
import { TargetChip } from "../../catalog/index.ts"
import { type ReasonContext, reasonRun, reasonText } from "../model/queueModel.ts"
import { runRoute } from "../model/runsModel.ts"

/**
 * Why a run of the queue waits: the first reason, a link to the run it names; the others in its
 * tooltip and read by a screen reader.
 */
export const ReasonLine = ({
  id,
  reasons,
  context,
}: {
  readonly id: string
  readonly reasons: ReadonlyArray<HoldReason>
  readonly context: ReasonContext
}) => {
  const show = useText()
  const [first, ...others] = reasons
  if (first === undefined) return null
  const holder = reasonRun(first)
  const sentence = <TextView text={reasonText(first, id, context)} />
  const more = others.map((one) => show(reasonText(one, id, context))).join(" ")
  const shown =
    holder === null ? (
      <span className="min-w-0 truncate">{sentence}</span>
    ) : (
      <a
        href={hrefOf(runRoute(holder))}
        className="relative z-[1] min-w-0 truncate underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-focus"
      >
        {sentence}
      </a>
    )
  return (
    <Tooltip content={more === "" ? null : more}>
      <span className="flex min-w-0 items-center gap-1">
        {shown}
        {more === "" ? null : <span className="sr-only"> {more}</span>}
      </span>
    </Tooltip>
  )
}

/**
 * A line of the queue: the grip that moves it in Up next, its state's mark, its place there, its
 * action (the link to the run), its target (the link to the target), what it does or why it waits,
 * and its time on the right.
 */
export const QueueRow = ({
  id,
  run,
  title,
  showTarget = true,
  handle = null,
  mark,
  position = null,
  meta,
  why,
  time,
  actions,
  controls,
}: {
  readonly id: string
  /** Its summary, as the runs list follows it; `undefined` while it is not read. */
  readonly run: RunSummary | undefined
  /** What the line is called, when not its run's action (a folded batch). */
  readonly title?: string | undefined
  /** Whether its target is shown: a folded batch has many, said in its title. */
  readonly showTarget?: boolean
  /** The grip of a sortable list (`RowSort.handle`); `null`: it does not move. */
  readonly handle?: ReactNode
  readonly mark: StateMarkProps
  readonly position?: number | null
  /** After its target: its folder, how far its steps went. */
  readonly meta?: ReactNode
  /** The second line: why it waits. */
  readonly why?: ReactNode
  readonly time?: ReactNode
  /** Shown on hover and focus. */
  readonly actions?: ReactNode
  /** Always shown: what the line asks of me (Approve). */
  readonly controls?: ReactNode
}) => {
  const [target] = run === undefined || !showTarget ? [] : Object.values(run.targets).flat()
  const row = (
    <Row
      href={hrefOf(runRoute(id))}
      leading={<StateMark {...mark} iconOnly />}
      title={
        <span className="flex min-w-0 items-center gap-2">
          {position === null ? null : (
            <span className="shrink-0 text-tertiary tabular-nums">{position}</span>
          )}
          <span className="min-w-0 truncate">
            {title ?? <TextView text={run?.label ?? literal("…")} />}
          </span>
        </span>
      }
      meta={[
        target === undefined ? null : (
          <TargetChip
            key="target"
            target={{ kind: target.kind, id: target.id }}
            label={target.label}
          />
        ),
        meta,
      ]}
      details={why === undefined || why === null ? undefined : why}
      trailing={time}
      actions={actions}
      controls={controls}
      density="double"
    />
  )
  return handle === null ? (
    row
  ) : (
    <div className="flex min-w-0 items-center pl-2">
      {handle}
      <div className="min-w-0 flex-1">{row}</div>
    </div>
  )
}
