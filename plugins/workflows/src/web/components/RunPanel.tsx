import { isEnded, type LaunchRequest, type Run, type RunStepView } from "@daive/sdk/contracts"
import { useT, useText } from "@daive/sdk/i18n/react"
import { AsyncContent, Button, FlowCanvas, Skeleton } from "@daive/sdk/ui"
import { hrefOf, type LaunchInput, loadableOf, useHost } from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { SquarePen } from "lucide-react"
import { useCallback, useMemo, useState } from "react"
import { WorkflowsMessages } from "../../messages.ts"
import { allSteps, DEFAULT_BUDGET, type WorkflowDocument } from "../../shared/document.ts"
import { loneRef } from "../../shared/refs.ts"
import { type RunHeads, runHeadsAtom, runStepsAtom, runWorkflowAtom } from "../data/runs.ts"
import { graphOf, itemCountOf, makeLayoutCache } from "../model/graph.ts"
import { itemKeyOf, stepOfKey } from "../model/items.ts"
import { workflowRoute } from "../routes.ts"
import { useCanvas, useCardLook, useStepTitle } from "./canvasNodes.ts"
import { ItemsList } from "./ItemsList.tsx"
import { StepPanel } from "./StepPanel.tsx"

/** The key of the head that holds the « Go on » top-ups of the budget (the engine's). */
const BUDGET_KEY = "$budget"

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

/** Its name, what it spent of its budget, and Edit: the page above says its state and stops it. */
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
  return (
    <header className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <h3 className="min-w-0 flex-1 truncate font-medium text-primary">{document.label}</h3>
      <span className="text-small text-secondary tabular-nums">
        {t("run.spent", { spent: spentOf(run, heads), budget: budgetOf(document, heads) })}
      </span>
      {name === null ? null : (
        <Button variant="secondary" size="sm" icon={SquarePen} href={hrefOf(workflowRoute(name))}>
          {t("run.edit")}
        </Button>
      )}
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
  const titleOfStep = useStepTitle()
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
  const openStep = open === null ? null : (open.node ?? stepOfKey(open.key))
  const openCard = graph.nodes.find((node) => node.id === openStep)
  const openTitle =
    open === null
      ? ""
      : openCard !== undefined
        ? openCard.step === null
          ? text(openCard.title)
          : titleOfStep(openCard.step)
        : openHead === null
          ? open.key
          : textTitle(openHead)
  return (
    <div className="flex flex-col gap-4">
      <RunHeader run={run} document={document} name={name} heads={heads} />
      <div className="@container overflow-hidden rounded-xl border border-default">
        {/* Beside the canvas when there is room for both, else under it. */}
        <div className="flex flex-col @4xl:h-[400px] @4xl:flex-row">
          <div className="h-[400px] min-w-0 shrink-0 @4xl:h-auto @4xl:flex-1 @4xl:shrink">
            <FlowCanvas
              mode="view"
              label={t("run.canvas")}
              nodes={flow.nodes}
              edges={flow.edges}
              frames={flow.frames}
              selected={open?.node === null || open === null ? [] : [open.node]}
              onSelect={(ids) => {
                const node = graph.nodes.find((one) => one.id === ids[0])
                // A step under an « each » ran once per item: the item that needs me most.
                const key = node === undefined ? null : (node.key ?? itemKeyOf(node.id, heads))
                setOpen(node === undefined || key === null ? null : { key, node: node.id })
              }}
            />
          </div>
          {open === null ? null : (
            <div className="border-t border-subtle @4xl:w-[400px] @4xl:shrink-0 @4xl:border-t-0 @max-4xl:[&>aside]:border-l-0">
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
                    <host.LaunchButton
                      input={retry}
                      label={WorkflowsMessages.text("run.tryAgain")}
                    />
                  ) : null
                }
              />
            </div>
          )}
        </div>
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
    <Skeleton className="h-[400px] w-full rounded-xl" />
  </div>
)

/**
 * The run's page of a workflow (`actionLooks.workflow.RunPanel`): the same canvas as the bench,
 * read-only, each card in its state (the page above has the cards of what it asks me); the panel of
 * a step; the items of each `each`; `Try again` on a failed step, which
 * launches the workflow again from what it kept.
 */
export const RunPanel = ({ run }: { readonly run: Run }) => {
  const t = useT(WorkflowsMessages)
  const copy = useAtomValue(runWorkflowAtom(run.id))
  // The canvas opens on what runs or waits for me: it is drawn once the steps are read.
  const steps = useAtomValue(runStepsAtom(run.id))
  return (
    <AsyncContent
      state={AsyncResult.isInitial(steps) ? { _tag: "Loading" } : loadableOf(copy)}
      skeleton={<CanvasSkeleton />}
      errorTitle={t("run.noCopyTitle")}
    >
      {(found) => <LiveRun run={run} document={found.document} name={found.name} />}
    </AsyncContent>
  )
}
