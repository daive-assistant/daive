import type { Run } from "@daive/sdk/contracts"
import { TextView, useT, useText } from "@daive/sdk/i18n/react"
import { Banner, Button, toast } from "@daive/sdk/ui"
import { failureTextOf } from "@daive/sdk/web"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { ArrowUpToLine, Hourglass, Play, ShieldQuestionMark, X } from "lucide-react"
import {
  approveRunsAtom,
  moveRunsAtom,
  queueViewAtom,
  runOrNoneAtom,
  useQueueSections,
} from "../data/queue.ts"
import { stopRunAtom } from "../data/runs.ts"
import { RunsWebMessages } from "../messages.ts"
import {
  canStartNow,
  heldByMe,
  type ReasonContext,
  reasonText,
  targetLabelOf,
} from "../model/queueModel.ts"
import { PlanChanges } from "./PlanChanges.tsx"
import { useStartNow } from "./StartAnywayDialog.tsx"

/** The run a reason names, as its page reads it; `undefined` for none or until it is read. */
const useNamed = (id: string | null) => {
  const run = useAtomValue(runOrNoneAtom(id))
  return AsyncResult.isSuccess(run) ? run.value : undefined
}

/**
 * The banner of a queued run, on its page: its place in Up next and around when it starts, then
 * why it waits, with Start now and Move to top; what changed in its plan with Approve when it waits
 * for my go-ahead; Remove.
 */
export const HoldBanner = ({ run }: { readonly run: Run }) => {
  const t = useT(RunsWebMessages)
  const show = useText()
  const sections = useQueueSections(useAtomValue(queueViewAtom))
  const approve = useAtomSet(approveRunsAtom, { mode: "promiseExit" })
  const stop = useAtomSet(stopRunAtom, { mode: "promiseExit" })
  const line =
    sections?.upNext.find((one) => one.id === run.id) ??
    sections?.approval.find((one) => one.id === run.id)
  const [first] = line?.reasons ?? []
  const named = useNamed(first?._tag === "Folder" || first?._tag === "Target" ? first.run : null)
  const approval = run.hold?.approval === true
  const at = line?.expected?._tag === "At" && !heldByMe(line.reasons) ? line.expected.at : null
  const position = line?.position ?? null
  const context: ReasonContext = {
    labelOf: (id) => (named?.id === id ? show(named.label) : null),
    targetOf: (id) =>
      id === run.id ? targetLabelOf(run) : named?.id === id ? targetLabelOf(named) : null,
    cut: (id) => named?.id === id && named.status === "interrupted",
  }
  const why = first === undefined || approval ? null : show(reasonText(first, run.id, context))
  const move = useAtomSet(moveRunsAtom, { mode: "promiseExit" })
  const { start, dialog } = useStartNow(context)
  const done = (exit: Parameters<typeof failureTextOf>[0], title: string) => {
    const failed = failureTextOf(exit)
    toast(
      failed === null
        ? { tone: "success", title }
        : { tone: "danger", title: <TextView text={failed} /> },
    )
  }
  return (
    <Banner
      tone={approval ? "waiting" : "neutral"}
      icon={approval ? ShieldQuestionMark : Hourglass}
      actions={
        <>
          {approval ? (
            <Button
              size="sm"
              variant="primary"
              onClick={async () => {
                const exit = await approve({
                  payload: { runs: [{ id: run.id, seen: run.request.seen }] },
                })
                if (exit._tag === "Success" && exit.value.changed.length > 0) {
                  toast({ tone: "waiting", title: t("queue.changedAgain") })
                } else done(exit, t("queue.approved", { n: 1 }))
              }}
            >
              {t("queue.approve")}
            </Button>
          ) : (
            <>
              {line !== undefined && canStartNow(line.reasons) ? (
                <Button size="sm" variant="secondary" icon={Play} onClick={() => void start(line)}>
                  {t("queue.startNow")}
                </Button>
              ) : null}
              {position === null || position === 1 ? null : (
                <Button
                  size="sm"
                  variant="ghost"
                  icon={ArrowUpToLine}
                  onClick={async () =>
                    done(
                      await move({ payload: { ids: [run.id], to: { _tag: "First" } } }),
                      t("queue.movedTop"),
                    )
                  }
                >
                  {t("queue.moveTop")}
                </Button>
              )}
            </>
          )}
          <Button
            size="sm"
            variant="ghost"
            icon={X}
            onClick={async () => done(await stop({ payload: { id: run.id } }), t("queue.removed"))}
          >
            {t("queue.remove")}
          </Button>
        </>
      }
    >
      <span className="flex flex-col gap-2">
        <span>
          {approval ? (
            <span className="font-medium">
              <TextView text={run.hold?.note ?? RunsWebMessages.text("hold.approval")} />
            </span>
          ) : position === null ? (
            <span className="font-medium">
              {line === undefined || line.reasons.length > 0 ? t("queuedNote") : t("hold.soon")}
            </span>
          ) : (
            <span className="font-medium">
              {at === null
                ? t("hold.inLine", { position })
                : t("hold.inLineAround", { position, at })}
            </span>
          )}
          {why === null ? null : <> {why}</>}
        </span>
        {approval ? <PlanChanges changes={run.hold?.changes ?? []} /> : null}
      </span>
      {dialog}
    </Banner>
  )
}
