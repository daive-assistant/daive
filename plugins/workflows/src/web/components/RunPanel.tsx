import {
  isEnded,
  type LaunchRequest,
  type Run,
  type RunStepView,
  runWorkState,
} from "@daive/sdk/contracts"
import { useFormatters, useT, useText } from "@daive/sdk/i18n/react"
import { AsyncContent, Button, FlowCanvas, Skeleton } from "@daive/sdk/ui"
import { hrefOf, type LaunchInput, loadableOf, StateMark, useHost } from "@daive/sdk/web"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { Exit } from "effect"
import { Square, SquarePen } from "lucide-react"
import { useCallback, useEffect, useMemo, useState } from "react"
import { WorkflowsMessages } from "../../messages.ts"
import { allSteps, DEFAULT_BUDGET, type WorkflowDocument } from "../../shared/document.ts"
import { loneRef } from "../../shared/refs.ts"
import { type RunHeads, runHeadsAtom, runWorkflowAtom, stopRunAtom } from "../data/runs.ts"
import { graphOf, itemCountOf, makeLayoutCache } from "../model/graph.ts"
import { workflowRoute } from "../routes.ts"
import { useCanvas, useCardLook } from "./canvasNodes.ts"
import { ItemsList } from "./ItemsList.tsx"
import { RunAsks } from "./RunAsks.tsx"
import { StepPanel } from "./StepPanel.tsx"

/** The key of the head that holds the « Go on » top-ups of the budget (the engine's). */
const BUDGET_KEY = "$budget"

/** Now, every second while `ticking`: a run that works shows how long it has. */
const useNow = (ticking: boolean): number => {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!ticking) return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [ticking])
  return now
}

/** What the run spent: its tree's usage as the core counts it, else what its ended steps cost. */
const spentOf = (run: Run, heads: RunHeads | null): number => {
  if (run.usage !== null) return run.usage.costUsd
  let sum = 0
  for (const head of heads?.values() ?? []) sum += head.costUsd ?? 0
  return sum
}

/** What the run may spend before it asks me: the workflow's budget and my « Go on ». */
const budgetOf = (document: WorkflowDocument, heads: RunHeads | null): number => {
  const raised = heads?.get(BUDGET_KEY)?.seen?.budget
  return typeof raised === "number" ? raised : (document.budget ?? DEFAULT_BUDGET)
}

/** `● Working · 12 min · $8.40 of $10`, then Stop while it goes, and Edit. */
const RunHeader = ({
  run,
  document,
  name,
  heads,
}: {
  readonly run: Run
  readonly document: WorkflowDocument
  readonly name: string | null
  readonly heads: RunHeads | null
}) => {
  const t = useT(WorkflowsMessages)
  const f = useFormatters()
  const host = useHost()
  const alive = !isEnded(run.status)
  const now = useNow(alive)
  const stop = useAtomSet(stopRunAtom, { mode: "promiseExit" })
  const [stopping, setStopping] = useState(false)
  const started = run.startedAt ?? run.createdAt
  const lasted = Math.max(0, (run.endedAt ?? now) - started)
  return (
    <header className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <h3 className="min-w-0 flex-1 truncate font-medium text-primary">{document.label}</h3>
      <span className="flex flex-wrap items-center gap-x-2 text-small text-secondary tabular-nums">
        <StateMark state={runWorkState(run)} />
        <span aria-hidden>·</span>
        <span>{f.duration(lasted)}</span>
        <span aria-hidden>·</span>
        <span>
          {t("run.spent", { spent: spentOf(run, heads), budget: budgetOf(document, heads) })}
        </span>
      </span>
      <span className="flex items-center gap-2">
        {alive ? (
          <Button
            variant="secondary"
            icon={Square}
            pending={stopping}
            onClick={async () => {
              setStopping(true)
              const exit = await stop({ payload: { id: run.id } })
              setStopping(false)
              if (Exit.isFailure(exit)) {
                host.toast({ tone: "danger", title: WorkflowsMessages.text("run.stopFailed") })
              }
            }}
          >
            {t("run.stop")}
          </Button>
        ) : null}
        {name === null ? null : (
          <Button variant="secondary" icon={SquarePen} href={hrefOf(workflowRoute(name))}>
            {t("run.edit")}
          </Button>
        )}
      </span>
    </header>
  )
}

/** What `Try again` launches: the same workflow on the same targets, from the steps it kept. */
const retryOf = (run: string, request: LaunchRequest): LaunchInput => ({
  targets: Object.values(request.targets).flat(),
  subject: request.subject,
  prefill: { inputs: request.inputs, workspace: request.workspace },
  reuse: { run, adopt: {}, until: null, items: null },
})

/** The step open in the panel: its key in the journal, and the card it is drawn by. */
interface Open {
  readonly key: string
  readonly node: string | null
}

/** The run of a workflow, live: the canvas in read mode, a step's panel, the items of an `each`. */
const LiveRun = ({
  run,
  document,
  name,
}: {
  readonly run: Run
  readonly document: WorkflowDocument
  readonly name: string | null
}) => {
  const t = useT(WorkflowsMessages)
  const heads = useAtomValue(runHeadsAtom(run.id))
  // The layout is made again only when the structure of the workflow changes.
  const cache = useMemo(() => makeLayoutCache(), [])
  const layout = cache.layoutOf(document)
  const graph = useMemo(
    () => graphOf(document, heads ?? new Map<string, RunStepView>(), {}, layout),
    [document, heads, layout],
  )
  const target = Object.values(run.targets).flat()[0]
  const text = useText()
  const lookOf = useCardLook()
  const flow = useCanvas(graph, {
    label: t("editor.launchCard"),
    summary: target === undefined ? t("editor.byItself") : t("bench.on", { target: target.label }),
  })
  const [open, setOpen] = useState<Open | null>(null)
  const ended = isEnded(run.status)
  const requestKey = ended ? JSON.stringify(run.request) : null
  const retry = useMemo(
    () => (requestKey === null ? null : retryOf(run.id, JSON.parse(requestKey) as LaunchRequest)),
    [run.id, requestKey],
  )
  const onOpen = useCallback((key: string) => setOpen({ key, node: null }), [])
  const host = useHost()
  const eaches = useMemo(() => {
    const steps = new Map(allSteps(document.steps).map(({ step }) => [step.id, step]))
    return graph.frames.flatMap((frame) => {
      const step = steps.get(frame.step)
      if (frame.kind !== "each" || frame.key === null || step?.kind !== "each") return []
      const head = heads?.get(frame.key)
      return [
        {
          key: frame.key,
          name: step.label ?? loneRef(step.of)?.path.at(-1) ?? step.id,
          total: itemCountOf(head) ?? head?.progress?.total ?? 0,
        },
      ]
    })
  }, [document, graph, heads])
  const openHead = open === null ? null : (heads?.get(open.key) ?? null)
  // The card of the step open: an item's is the one of its step, whatever item it is of.
  const openStep =
    open === null
      ? null
      : (open.node ??
        open.key
          .split(".")
          .at(-1)
          ?.replace(/\[\d+\]$/, ""))
  const openCard = graph.nodes.find((node) => node.id === openStep)
  const openTitle =
    open === null
      ? ""
      : openCard !== undefined
        ? text(openCard.title)
        : openHead === null
          ? open.key
          : textTitle(openHead)
  return (
    <div className="flex flex-col gap-4">
      <RunHeader run={run} document={document} name={name} heads={heads} />
      <RunAsks run={run.id} heads={heads} />
      <div className="@container relative flex h-[460px] overflow-hidden rounded-xl border border-default">
        <div className="min-w-0 flex-1">
          <FlowCanvas
            mode="view"
            label={t("run.canvas")}
            nodes={flow.nodes}
            edges={flow.edges}
            frames={flow.frames}
            selected={open?.node === null || open === null ? [] : [open.node]}
            onSelect={(ids) => {
              const node = graph.nodes.find((one) => one.id === ids[0])
              setOpen(node?.key == null ? null : { key: node.key, node: node.id })
            }}
          />
        </div>
        {open === null ? null : (
          <div className="shrink-0 @max-3xl:absolute @max-3xl:inset-y-0 @max-3xl:right-0 @max-3xl:z-20 @max-3xl:shadow-lg [&>aside]:w-[400px] [&>aside]:max-w-full">
            <StepPanel
              look={
                openCard === undefined ? lookOf("action") : lookOf(openCard.kind, openCard.step)
              }
              run={run.id}
              stepKey={open.key}
              title={openTitle}
              head={openHead}
              onClose={() => setOpen(null)}
              actions={
                retry !== null &&
                (openHead?.state === "failed" || openHead?.state === "stopped") ? (
                  <host.LaunchButton input={retry} label={WorkflowsMessages.text("run.tryAgain")} />
                ) : null
              }
            />
          </div>
        )}
      </div>
      {open === null ? <p className="text-small text-secondary">{t("run.select")}</p> : null}
      {eaches.map((each) => (
        <ItemsList
          key={each.key}
          run={run.id}
          each={each.key}
          name={each.name}
          total={each.total}
          selected={open?.key ?? null}
          onOpen={onOpen}
          retry={retry}
        />
      ))}
    </div>
  )
}

/** A head's title as plain words, for a step the canvas does not draw (an item's). */
const textTitle = (head: RunStepView): string =>
  "literal" in head.title ? head.title.literal : head.key

/** The canvas while the workflow of the run is read. */
const CanvasSkeleton = () => (
  <div className="flex flex-col gap-4">
    <Skeleton className="h-5 w-2/5" />
    <Skeleton className="h-[460px] w-full rounded-xl" />
  </div>
)

/**
 * The run's page of a workflow (`actionLooks.workflow.RunPanel`): the same canvas as the bench,
 * read-only, each card in its state; what the run and its children ask of me as the core's
 * cards; the panel of a step; the items of each `each`; `Try again` on a failed step, which
 * launches the workflow again from what it kept.
 */
export const RunPanel = ({ run }: { readonly run: Run }) => {
  const t = useT(WorkflowsMessages)
  const copy = useAtomValue(runWorkflowAtom(run.id))
  return (
    <AsyncContent
      state={loadableOf(copy)}
      skeleton={<CanvasSkeleton />}
      errorTitle={t("run.noCopyTitle")}
    >
      {(found) => <LiveRun run={run} document={found.document} name={found.name} />}
    </AsyncContent>
  )
}
