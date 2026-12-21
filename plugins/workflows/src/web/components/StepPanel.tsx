import {
  type RunStepHead,
  type RunStepState,
  type TrustedValue,
  textOf,
  type WorkState,
} from "@daive/sdk/contracts"
import { TextView, useFormatters, useT } from "@daive/sdk/i18n/react"
import { AsyncContent, Button, KeyValueGrid, Skeleton } from "@daive/sdk/ui"
import { hrefOf, loadableOf, StateMark } from "@daive/sdk/web"
import { useAtomRefresh, useAtomValue } from "@effect/atom-react"
import { X } from "lucide-react"
import { type ReactNode, useEffect } from "react"
import { WorkflowsMessages } from "../../messages.ts"
import { stepAtom } from "../data/runs.ts"

/** How a step's state shows, in the words and tones of every state of Daive. */
export const STEP_WORK_STATE: Readonly<Record<RunStepState, WorkState>> = {
  working: "working",
  sending: "working",
  needsMe: "needsMe",
  waiting: "waiting",
  done: "done",
  skipped: "done",
  failed: "failed",
  stopped: "stopped",
}

const valuesOf = (values: Readonly<Record<string, TrustedValue>> | undefined) =>
  Object.entries(values ?? {}).map(([key, one]) => ({
    key,
    value: one.value === null ? "—" : textOf(one.value),
  }))

const Values = ({
  title,
  values,
  tone,
}: {
  readonly title: string
  readonly values: Readonly<Record<string, TrustedValue>> | undefined
  readonly tone: "input" | "output"
}) => {
  const t = useT(WorkflowsMessages)
  const items = valuesOf(values)
  return (
    <section className="flex flex-col gap-1.5">
      <h4 className="text-caption font-medium text-tertiary uppercase">{title}</h4>
      {items.length === 0 ? (
        <p className="text-small text-tertiary">{t("panel.nothing")}</p>
      ) : (
        <KeyValueGrid items={items} tone={tone} aria-label={title} />
      )}
    </section>
  )
}

/** What a head says of itself: its state, what it gave in a word, why it failed, its child. */
const HeadFacts = ({ head }: { readonly head: RunStepHead }) => {
  const t = useT(WorkflowsMessages)
  const f = useFormatters()
  return (
    <div className="flex flex-col gap-2 text-small">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <StateMark
          state={STEP_WORK_STATE[head.state]}
          {...(head.state === "skipped" ? { word: WorkflowsMessages.text("step.skipped") } : {})}
        />
        {head.detail === null ? null : (
          <span className="text-secondary">
            <TextView text={head.detail} />
          </span>
        )}
        {head.costUsd === null ? null : (
          <span className="text-secondary tabular-nums">
            {t("panel.cost")} {f.usd(head.costUsd)}
          </span>
        )}
      </div>
      {head.error === null ? null : (
        <p className="text-danger">
          <TextView text={head.error} />
        </p>
      )}
      <div className="flex flex-wrap gap-x-3 gap-y-1 text-secondary">
        {head.run === null ? null : (
          <a href={hrefOf(`/runs/${head.run}`)} className="text-link hover:underline">
            {t("panel.run")}
          </a>
        )}
        {head.keptFrom === null ? null : (
          <span>
            {t("panel.kept")}{" "}
            <a href={hrefOf(`/runs/${head.keptFrom}`)} className="text-link hover:underline">
              {head.keptFrom}
            </a>
          </span>
        )}
      </div>
    </div>
  )
}

/**
 * The panel of one step of a run, read-only: its head (state, what it gave in a word, why it
 * failed, the run that did it) and its values, what it was given and what it gave, read when the
 * panel opens (`ReadRunStep`) and again each time its head moves.
 */
export const StepPanel = ({
  run,
  stepKey,
  title,
  head,
  onClose,
  actions,
}: {
  readonly run: string
  /** The key of the step in the journal: `green[2].fix`. */
  readonly stepKey: string
  readonly title: string
  /** Its head as the run's steps say it now; `null` before it began. */
  readonly head: RunStepHead | null
  readonly onClose: () => void
  /** What may be done to it (`Try again`). */
  readonly actions?: ReactNode
}) => {
  const t = useT(WorkflowsMessages)
  const atom = stepAtom(run, stepKey)
  const read = useAtomValue(atom)
  const refresh = useAtomRefresh(atom)
  const moved = head === null ? null : `${head.state}:${head.endedAt ?? head.startedAt}`
  // What it gave is written when it ends: read again each time its head moves.
  useEffect(() => {
    if (moved !== null) refresh()
  }, [moved, refresh])
  return (
    <section
      aria-label={title}
      className="flex flex-col gap-4 rounded-xl border border-default bg-surface p-4"
    >
      <header className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-0.5">
          <h3 className="truncate font-medium text-primary">{title}</h3>
          <code className="truncate font-mono text-mono-sm text-tertiary">{stepKey}</code>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {actions}
          <Button
            variant="ghost"
            icon={X}
            aria-label={t("panel.close")}
            title={t("panel.close")}
            onClick={onClose}
          />
        </div>
      </header>
      {head === null ? (
        <p className="text-small text-secondary">{t("panel.notStarted")}</p>
      ) : (
        <>
          <HeadFacts head={head} />
          <AsyncContent
            state={loadableOf(read)}
            skeleton={<Skeleton className="h-16 w-full rounded-md" />}
            errorTitle={t("panel.error")}
            onRetry={refresh}
          >
            {(step) => (
              <div className="flex flex-col gap-4">
                <Values title={t("panel.gets")} values={step.values.inputs} tone="input" />
                <Values title={t("panel.gave")} values={step.values.outputs} tone="output" />
              </div>
            )}
          </AsyncContent>
        </>
      )}
    </section>
  )
}
