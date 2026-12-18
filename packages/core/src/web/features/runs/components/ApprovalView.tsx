import type { Run } from "@daive/sdk/contracts"
import { TextView, useT, useText } from "@daive/sdk/i18n/react"
import { Button, toast } from "@daive/sdk/ui"
import { failureTextOf } from "@daive/sdk/web"
import { useAtomSet } from "@effect/atom-react"
import { Play } from "lucide-react"
import { type KeyboardEvent, useState } from "react"
import { answerSettling, markAnswerSent } from "../../sessions/index.ts"
import { approveRunsAtom } from "../data/queue.ts"
import { RunsWebMessages } from "../messages.ts"
import { folderLabelOf } from "../model/queueModel.ts"
import { PlanChanges } from "./PlanChanges.tsx"

/**
 * A queued run that waits for my go-ahead (`hold.approval`), answered where it is read: what it
 * does, on what, in which folder, what changed in its plan, and "Start it", which approves it on
 * the plan shown (`seen`). Another plan than the one shown is not approved: it is held again, and
 * says why. `Mod+Enter` from inside it starts it, never held down nor right after an answer.
 */
export const ApprovalView = ({
  run,
  onApproved,
}: {
  readonly run: Run
  /** Hears the go-ahead once it went through on the plan shown. */
  readonly onApproved?: (() => void) | undefined
}) => {
  const t = useT(RunsWebMessages)
  const text = useText()
  const approve = useAtomSet(approveRunsAtom, { mode: "promiseExit" })
  const [pending, setPending] = useState(false)
  const targets = Object.values(run.targets)
    .flat()
    .map((ref) => ref.label)
    .join(", ")
  const folder = run.claims.folder
  const go = async () => {
    setPending(true)
    markAnswerSent()
    const exit = await approve({ payload: { runs: [{ id: run.id, seen: run.request.seen }] } })
    setPending(false)
    const failed = failureTextOf(exit)
    if (failed !== null) {
      toast({ tone: "danger", title: <TextView text={failed} /> })
      return
    }
    if (exit._tag === "Success" && exit.value.changed.length > 0) {
      toast({ tone: "waiting", title: t("queue.changedAgain") })
      return
    }
    toast({ tone: "success", title: t("queue.approved", { n: 1 }) })
    onApproved?.()
  }
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== "Enter" || !(event.metaKey || event.ctrlKey)) return
    event.preventDefault()
    if (event.repeat || answerSettling() || pending) return
    void go()
  }
  return (
    <section
      data-testid="run-approval"
      aria-label={t("approval.label", { action: text(run.label) })}
      tabIndex={-1}
      onKeyDown={onKeyDown}
      className="flex w-full min-w-0 flex-col gap-2 outline-hidden"
    >
      <span className="font-medium text-primary">
        <TextView text={run.label} />
      </span>
      <ul className="flex flex-col gap-0.5 text-small text-secondary">
        {targets === "" ? null : <li>{t("approval.on", { targets })}</li>}
        <li>
          {folder === null
            ? t("approval.noFolder")
            : t("approval.folder", { folder: folderLabelOf(folder) })}
        </li>
        {run.hold?.note == null ? null : (
          <li>
            <TextView text={run.hold.note} />
          </li>
        )}
      </ul>
      <PlanChanges changes={run.hold?.changes ?? []} />
      <div className="flex flex-wrap gap-2">
        <Button
          variant="primary"
          size="sm"
          icon={Play}
          shortcut="Mod+Enter"
          pending={pending}
          onClick={() => void go()}
        >
          {t("approval.start")}
        </Button>
      </div>
    </section>
  )
}
