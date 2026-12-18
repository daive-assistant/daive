import { QueueMessages, type Text } from "@daive/sdk/contracts"
import { TextView, useT } from "@daive/sdk/i18n/react"
import { ConfirmDialog, toast } from "@daive/sdk/ui"
import { failureTextOf } from "@daive/sdk/web"
import { useAtomSet } from "@effect/atom-react"
import { Exit } from "effect"
import { useState } from "react"
import { setRunStartAtom } from "../data/queue.ts"
import { RunsWebMessages } from "../messages.ts"
import {
  canStartNow,
  folderLabelOf,
  type HeldBy,
  type ReasonContext,
  reasonText,
  startRiskOf,
  type WaitingLine,
} from "../model/queueModel.ts"

/**
 * The second click of Start now, when another family holds the run's folder or target: it says
 * the risk ("“Review” writes in api · fix/login. Both would change the same files."), then
 * `Start anyway` or `Cancel`. A failure stays in the dialog.
 */
export const StartAnywayDialog = ({
  risk,
  onOpenChange,
  onConfirm,
}: {
  /** The risk to say; `null`: closed. */
  readonly risk: Text | null
  readonly onOpenChange: (open: boolean) => void
  /** Starts it past the folder or the target; a `Text` says why it did not. */
  readonly onConfirm: () => Promise<Text | null>
}) => {
  const t = useT(RunsWebMessages)
  return (
    <ConfirmDialog
      open={risk !== null}
      onOpenChange={onOpenChange}
      title={t("queue.startAnywayTitle")}
      body={risk === null ? undefined : <TextView text={risk} />}
      confirmLabel={t("queue.startAnyway")}
      onConfirm={async () => {
        const failed = await onConfirm()
        if (failed !== null) throw failed
      }}
      describeError={(cause) => <TextView text={cause as Text} />}
    />
  )
}

/** The risk Start now asks a second click for, in a sentence. */
const riskTextOf = (risk: HeldBy, id: string, context: ReasonContext): Text => {
  const action = context.labelOf(risk.run)
  if (action === null) return reasonText(risk, id, context)
  return risk._tag === "Folder"
    ? QueueMessages.text("folderRisk", { action, folder: folderLabelOf(risk.folder) })
    : QueueMessages.text("targetRisk", { action })
}

/** Says how a start went, in a toast. */
const told = (failed: Text | null, done: string) =>
  toast(
    failed === null
      ? { tone: "success", title: done }
      : { tone: "danger", title: <TextView text={failed} /> },
  )

/**
 * Start now: past the places, the pause, the hour, the order and Claude's limit; past a folder or
 * a target another family holds only after a second click that says the risk (`dialog`, to mount).
 * Never on a line that waits for my go-ahead (Approve is the way) nor without its plugin.
 */
export const useStartNow = (context: ReasonContext) => {
  const t = useT(RunsWebMessages)
  const setStart = useAtomSet(setRunStartAtom, { mode: "promiseExit" })
  const [asking, setAsking] = useState<{ readonly id: string; readonly risk: Text } | null>(null)
  const start = async (line: Pick<WaitingLine, "id" | "reasons">) => {
    if (!canStartNow(line.reasons)) {
      const approval = line.reasons.some((reason) => reason._tag === "Approval")
      toast({
        tone: "warning",
        title: t(approval ? "queue.startNowHere" : "queue.startNowMissing"),
      })
      return
    }
    const risk = startRiskOf(line.reasons)
    if (risk !== null) {
      setAsking({ id: line.id, risk: riskTextOf(risk, line.id, context) })
      return
    }
    const exit = await setStart({ payload: { id: line.id, start: { _tag: "Now", over: false } } })
    told(failureTextOf(exit), t("queue.started"))
  }
  const dialog = (
    <StartAnywayDialog
      risk={asking?.risk ?? null}
      onOpenChange={(open) => {
        if (!open) setAsking(null)
      }}
      onConfirm={async () => {
        if (asking === null) return null
        const exit = await setStart({
          payload: { id: asking.id, start: { _tag: "Now", over: true } },
        })
        if (Exit.isSuccess(exit)) told(null, t("queue.started"))
        return failureTextOf(exit)
      }}
    />
  )
  return { start, dialog }
}
