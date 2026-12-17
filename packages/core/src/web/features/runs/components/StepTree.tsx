import { isRunUnderWay } from "@daive/sdk/contracts"
import { useT } from "@daive/sdk/i18n/react"
import { Banner, ListSkeleton, Section } from "@daive/sdk/ui"
import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { CircleAlert } from "lucide-react"
import { stepRunsAtom } from "../data/runs.ts"
import { RunsWebMessages } from "../messages.ts"
import { stepRowsOf } from "../model/runsModel.ts"
import { RunRow } from "./RunRow.tsx"
import { useNow } from "./useNow.ts"

/**
 * "Steps": the runs this run launched, in the order it launched them, each step's own steps
 * indented under it, as the runs list shows a run. Nothing when it launched none.
 */
export const StepTree = ({ run }: { readonly run: string }) => {
  const t = useT(RunsWebMessages)
  const result = useAtomValue(stepRunsAtom(run))
  const rows = AsyncResult.isSuccess(result) ? stepRowsOf(run, result.value) : []
  const now = useNow(rows.some(({ run: step }) => isRunUnderWay(step.status)))
  if (AsyncResult.isInitial(result)) return <ListSkeleton rows={2} />
  if (AsyncResult.isFailure(result)) {
    return (
      <Banner tone="danger" icon={CircleAlert}>
        {t("stepsLoadFailed")}
      </Banner>
    )
  }
  if (rows.length === 0) return null
  return (
    <Section title={t("steps")} count={rows.length}>
      <ul
        aria-label={t("steps")}
        data-testid="run-steps"
        className="divide-y divide-subtle overflow-hidden rounded-xl border border-default bg-raised shadow-xs"
      >
        {rows.map(({ run: step, depth }) => (
          <li
            key={step.id}
            style={depth === 0 ? undefined : { marginLeft: `${depth * 1.5}rem` }}
            className={depth === 0 ? undefined : "border-l border-default"}
          >
            <RunRow run={step} now={now} step />
          </li>
        ))}
      </ul>
    </Section>
  )
}
