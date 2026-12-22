import {
  type RunStepHead,
  type RunStepState,
  type TrustedValue,
  textOf,
  type Value,
  type WorkState,
} from "@daive/sdk/contracts"
import { TextView, useFormatters, useT } from "@daive/sdk/i18n/react"
import { AsyncContent, Skeleton } from "@daive/sdk/ui"
import { hrefOf, loadableOf, StateMark } from "@daive/sdk/web"
import { useAtomRefresh, useAtomValue } from "@effect/atom-react"
import { ChevronDown } from "lucide-react"
import { type ReactNode, useEffect } from "react"
import { WorkflowsMessages } from "../../messages.ts"
import { stepAtom } from "../data/runs.ts"
import { itemWords } from "../model/items.ts"
import type { CardLook } from "./canvasNodes.ts"
import { InspectorPanel } from "./InspectorPanel.tsx"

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

/** A value whole: text as it is, the rest as JSON one reads. */
const wholeOf = (value: Value): string =>
  typeof value === "object" && value !== null ? JSON.stringify(value, null, 2) : textOf(value)

/** One value, by its name: in a few words, and whole once unfolded when there is more. */
const ValueRow = ({
  name,
  value,
  tone,
}: {
  readonly name: string
  readonly value: Value
  readonly tone: "input" | "output"
}) => {
  const t = useT(WorkflowsMessages)
  const words = Array.isArray(value)
    ? [t("run.items", { count: value.length }), itemWords(value[0])]
        .filter((one) => one !== null && one !== "")
        .join(" · ")
    : (itemWords(value) ?? "—")
  const whole = value === null ? "" : wholeOf(value)
  const line = (
    <>
      <span className={tone === "input" ? "shrink-0 text-accent" : "shrink-0 text-success"}>
        {name}
      </span>
      <span className="min-w-0 flex-1 truncate text-primary">{words}</span>
    </>
  )
  if (whole === words || value === null) {
    return <div className="flex items-baseline gap-3 px-2.5 py-1.5">{line}</div>
  }
  return (
    <details className="group">
      <summary className="flex cursor-pointer list-none items-baseline gap-3 px-2.5 py-1.5 transition-colors duration-fast hover:bg-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus [&::-webkit-details-marker]:hidden">
        {line}
        <ChevronDown
          aria-hidden
          className="size-3.5 shrink-0 self-center text-tertiary transition-transform duration-fast group-open:rotate-180"
        />
      </summary>
      <pre className="max-h-72 overflow-auto border-t border-subtle bg-sunken/50 px-2.5 py-2 break-words whitespace-pre-wrap text-secondary">
        {whole}
      </pre>
    </details>
  )
}

/** What a step was given, or what it gave, by name. */
export const Values = ({
  title,
  values,
  tone,
}: {
  readonly title: string
  readonly values: Readonly<Record<string, TrustedValue>> | undefined
  readonly tone: "input" | "output"
}) => {
  const t = useT(WorkflowsMessages)
  const items = Object.entries(values ?? {})
  return (
    <section className="flex flex-col gap-1.5" aria-label={title}>
      <h4 className="text-caption font-medium text-tertiary uppercase">{title}</h4>
      {items.length === 0 ? (
        <p className="text-small text-tertiary">{t("panel.nothing")}</p>
      ) : (
        <div className="divide-y divide-subtle overflow-hidden rounded-lg border border-default font-mono text-mono-sm">
          {items.map(([name, one]) => (
            <ValueRow key={name} name={name} value={one.value} tone={tone} />
          ))}
        </div>
      )}
    </section>
  )
}

/** What a head says of itself: its state, what it gave in a word, why it failed, its child. */
export const HeadFacts = ({ head }: { readonly head: RunStepHead }) => {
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
  look,
  title,
  head,
  onClose,
  actions,
}: {
  readonly run: string
  /** The key of the step in the journal: `green[2].fix`. */
  readonly stepKey: string
  readonly look: CardLook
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
    <InspectorPanel label={title} look={look} title={title} subtitle={stepKey} onClose={onClose}>
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4">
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
            {actions}
          </>
        )}
      </div>
    </InspectorPanel>
  )
}
