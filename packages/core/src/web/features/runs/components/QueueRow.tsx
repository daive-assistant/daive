import { type HoldReason, type RunSummary, ruleKeyOf, seenOf } from "@daive/sdk/contracts"
import { literal } from "@daive/sdk/i18n"
import { TextView, useT, useText } from "@daive/sdk/i18n/react"
import { Button, Row, Tooltip, toast } from "@daive/sdk/ui"
import {
  causeTextOf,
  hrefOf,
  type ReasonContext,
  reasonText,
  StateMark,
  type StateMarkProps,
} from "@daive/sdk/web"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { Exit } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Zap } from "lucide-react"
import { type ReactNode, useState } from "react"
import { AutomationsWebMessages, allowAloneAtom, automationsAtom } from "../../automations/index.ts"
import { TargetChip } from "../../catalog/index.ts"
import { reasonRun } from "../model/queueModel.ts"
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
 * « Run, and let it start alone again », beside Approve, for a run its rule held because what I
 * allowed changed since my yes: my yes to the rule on what it would start alone now, then, only
 * once it is given, my go-ahead to this run (`approve`). Nothing for another run.
 */
export const AloneAgainButton = ({
  run,
  approve,
}: {
  readonly run: RunSummary | undefined
  /** My go-ahead to the run; `false` while it cannot be given yet (its plan is read). */
  readonly approve: (() => Promise<void>) | false
}) => {
  const t = useT(AutomationsWebMessages)
  const show = useText()
  const automations = useAtomValue(automationsAtom)
  const allow = useAtomSet(allowAloneAtom, { mode: "promiseExit" })
  const [pending, setPending] = useState(false)
  const by = run?.launchedBy
  const rule =
    by?._tag === "Rule" && AsyncResult.isSuccess(automations)
      ? automations.value.rules.find((one) => ruleKeyOf(one) === by.rule)
      : undefined
  const sight = rule?.sight ?? null
  if (run === undefined || rule === undefined || rule.standing !== "changed" || sight === null)
    return null
  const again = async () => {
    if (approve === false) return
    setPending(true)
    const exit = await allow({ payload: { owner: rule.owner, rule: rule.id, seen: seenOf(sight) } })
    if (Exit.isFailure(exit)) {
      setPending(false)
      toast({ tone: "danger", title: <TextView text={causeTextOf(exit.cause)} /> })
      return
    }
    await approve()
    setPending(false)
  }
  return (
    <Button
      size="sm"
      variant="secondary"
      icon={Zap}
      pending={pending || approve === false}
      aria-label={t("changed.runAgainNamed", { name: show(run.label) })}
      onClick={() => void again()}
    >
      {t("changed.runAgain")}
    </Button>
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
