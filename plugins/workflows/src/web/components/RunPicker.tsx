import { newDraftId, type RunSummary } from "@daive/sdk/contracts"
import { TextView, useFormatters, useT, useText } from "@daive/sdk/i18n/react"
import { AsyncContent, Dialog, EmptyState, List, ListSkeleton } from "@daive/sdk/ui"
import { loadableOf, navigate, useHost } from "@daive/sdk/web"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { Exit } from "effect"
import { History } from "lucide-react"
import { useState } from "react"
import { WorkflowsMessages } from "../../messages.ts"
import { endedRunsAtom, openBenchAtom } from "../data/atoms.ts"
import { benchRoute } from "../routes.ts"

/** The runs listed: those that ended, the latest first. */
const RunsList = ({ onPick }: { readonly onPick: (run: RunSummary) => void }) => {
  const t = useT(WorkflowsMessages)
  const text = useText()
  const f = useFormatters()
  const runs = useAtomValue(endedRunsAtom)
  return (
    <AsyncContent
      state={loadableOf(runs)}
      skeleton={<ListSkeleton rows={4} />}
      errorTitle={t("bench.runsFailed")}
      isEmpty={(all) => all.length === 0}
      empty={<EmptyState icon={History} title={t("bench.noRuns")} />}
    >
      {(all) => (
        <List
          aria-label={t("list.pickRun")}
          items={all}
          getKey={(run) => run.id}
          onOpen={onPick}
          renderRow={(run) => (
            <button
              type="button"
              className="flex w-full min-w-0 items-center justify-between gap-3 text-left"
              onClick={() => onPick(run)}
            >
              <span className="truncate font-medium text-primary">{text(run.label)}</span>
              <span className="shrink-0 text-small text-secondary">
                {Object.values(run.targets)
                  .flat()
                  .map((one) => one.label)
                  .join(", ")}
                {run.endedAt === null ? null : ` · ${f.relativeTime(run.endedAt, Date.now())}`}
              </span>
            </button>
          )}
        />
      )}
    </AsyncContent>
  )
}

/**
 * « Pick a run »: a run that ended starts a bench, adopted (nothing runs again); a run of a
 * workflow opens that workflow's bench on its data.
 */
export const RunPicker = ({
  open,
  onOpenChange,
}: {
  readonly open: boolean
  readonly onOpenChange: (open: boolean) => void
}) => {
  const t = useT(WorkflowsMessages)
  const host = useHost()
  const openBench = useAtomSet(openBenchAtom, { mode: "promiseExit" })
  const [pending, setPending] = useState(false)
  const pick = async (run: RunSummary) => {
    setPending(true)
    const exit = await openBench({
      payload: { id: newDraftId(Date.now(), Math.random()), from: { _tag: "Run", run: run.id } },
    })
    setPending(false)
    if (Exit.isFailure(exit)) {
      host.toast({ tone: "danger", title: WorkflowsMessages.text("list.openFailed") })
      return
    }
    onOpenChange(false)
    navigate(benchRoute(exit.value.id))
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={t("list.pickRun")} size="lg">
      <div aria-busy={pending}>{open ? <RunsList onPick={(run) => void pick(run)} /> : null}</div>
      {pending ? (
        <p className="text-small text-secondary">
          <TextView text={WorkflowsMessages.text("bench.opening")} />
        </p>
      ) : null}
    </Dialog>
  )
}
