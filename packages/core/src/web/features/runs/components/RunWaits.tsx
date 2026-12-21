import { useT } from "@daive/sdk/i18n/react"
import { SkeletonText } from "@daive/sdk/ui"
import type { RunWaitsProps } from "@daive/sdk/web"
import { runAtom } from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { RunsWebMessages } from "../messages.ts"
import { AskWaitView, ConfirmWaitView } from "./WaitView.tsx"

/**
 * `Host.RunWaits`: the core's cards for what the run `run` asks of me, its writes that wait for my
 * yes (`Confirm`) and its questions (`Ask`), each answered through `AnswerWait`. A child's are read
 * on the child: a surface places one for it. Nothing when it asks nothing.
 */
export const RunWaits = ({ run: id, compact = false }: RunWaitsProps) => {
  const t = useT(RunsWebMessages)
  const result = useAtomValue(runAtom(id))
  if (AsyncResult.isInitial(result)) {
    return (
      <span role="status" aria-label={t("waits.loading")}>
        <SkeletonText lines={1} />
      </span>
    )
  }
  if (!AsyncResult.isSuccess(result)) {
    return <span className="text-small text-danger">{t("waits.failed")}</span>
  }
  const run = result.value
  const waits = run.waits.filter((wait) => wait._tag === "Confirm" || wait._tag === "Ask")
  if (waits.length === 0) return null
  return (
    <ul data-testid="run-waits" className={`flex flex-col ${compact ? "gap-2" : "gap-4"}`}>
      {waits.map((wait) => (
        <li key={wait.id} className="min-w-0">
          {wait._tag === "Confirm" ? (
            <ConfirmWaitView run={run} wait={wait} />
          ) : wait._tag === "Ask" ? (
            <AskWaitView run={run} wait={wait} compact={compact} />
          ) : null}
        </li>
      ))}
    </ul>
  )
}
