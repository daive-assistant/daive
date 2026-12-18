import type { HoldReason, QueueView, RunSummary } from "@daive/sdk/contracts"
import { TextView, useT, useText } from "@daive/sdk/i18n/react"
import { Banner, Button, ErrorState, List, SkeletonRow, toast } from "@daive/sdk/ui"
import { causeTextOf, failureTextOf, navigate, runMarkOf } from "@daive/sdk/web"
import { useAtomRefresh, useAtomSet, useAtomValue } from "@effect/atom-react"
import { Exit, Option } from "effect"
import { AsyncResult } from "effect/reactivity"
import { CirclePause, Folder, Hourglass, RotateCcw } from "lucide-react"
import { type ReactNode, useMemo } from "react"
import {
  approveRunsAtom,
  queueAtom,
  seenOfAtom,
  setRunStartAtom,
  useQueueSections,
} from "../data/queue.ts"
import { runsAtom, stopRunAtom } from "../data/runs.ts"
import { RunsWebMessages } from "../messages.ts"
import {
  folderLabelOf,
  heldByMe,
  type ReasonContext,
  targetLabelOf,
  type WaitingLine,
  type WorkingLine,
} from "../model/queueModel.ts"
import { runRoute } from "../model/runsModel.ts"
import { CutByRestart } from "./CutByRestart.tsx"
import { ExpectedTime } from "./ExpectedTime.tsx"
import { PlanChanges } from "./PlanChanges.tsx"
import { QueueRow, ReasonLine } from "./QueueRow.tsx"

/** A section's title, its count, and what it says on its right. */
const SectionTitle = ({
  title,
  count,
  right,
}: {
  readonly title: string
  readonly count: string
  readonly right?: ReactNode
}) => (
  <div className="flex min-h-7 items-center gap-2 px-1">
    <h2 className="text-caption font-medium tracking-wider text-tertiary uppercase">{title}</h2>
    <span className="text-caption text-tertiary tabular-nums">{count}</span>
    {right === undefined ? null : <span className="ml-auto flex items-center gap-2">{right}</span>}
  </div>
)

/** The runs the list follows, by id, and what the reasons say of them. */
const useRunsById = (): {
  readonly byId: ReadonlyMap<string, RunSummary>
  readonly context: ReasonContext
} => {
  const runs = useAtomValue(runsAtom)
  const show = useText()
  return useMemo(() => {
    const byId = new Map(
      (AsyncResult.isSuccess(runs) ? runs.value : []).map((run) => [run.id, run]),
    )
    return {
      byId,
      context: {
        labelOf: (id) => {
          const run = byId.get(id)
          return run === undefined ? null : show(run.label)
        },
        targetOf: (id) => targetLabelOf(byId.get(id)),
        cut: (id) => byId.get(id)?.status === "interrupted",
      },
    }
  }, [runs, show])
}

/** Says how a move on the queue went, in a toast. */
const tell = (exit: Exit.Exit<unknown, unknown>, done: string) => {
  const failed = failureTextOf(exit)
  toast(
    failed === null
      ? { tone: "success", title: done }
      : { tone: "danger", title: <TextView text={failed} /> },
  )
}

/** Approve a run on the plan its page reads, or say the plan changed again. */
const useApprove = () => {
  const t = useT(RunsWebMessages)
  const approve = useAtomSet(approveRunsAtom, { mode: "promiseExit" })
  return async (runs: ReadonlyArray<{ readonly id: string; readonly seen: string }>) => {
    if (runs.length === 0) return
    const exit = await approve({ payload: { runs } })
    if (Exit.isSuccess(exit) && exit.value.changed.length > 0) {
      toast({ tone: "waiting", title: t("queue.changedAgain") })
      return
    }
    tell(exit, t("queue.approved", { n: runs.length }))
  }
}

/** Remove a queued run: it is stopped, and nothing of it is recreated. */
const useRemove = () => {
  const t = useT(RunsWebMessages)
  const stop = useAtomSet(stopRunAtom, { mode: "promiseExit" })
  return async (id: string) => tell(await stop({ payload: { id } }), t("queue.removed"))
}

/** A root that works: its folder, how far its steps went, around when it ends. */
const WorkingRow = ({
  line,
  run,
}: {
  readonly line: WorkingLine
  readonly run: RunSummary | undefined
}) => {
  const t = useT(RunsWebMessages)
  const folder = run?.claims.folder ?? null
  return (
    <QueueRow
      id={line.id}
      run={run}
      mark={runMarkOf({ status: line.status })}
      meta={
        folder === null ? null : (
          <span className="flex items-center gap-1">
            <Folder aria-hidden className="size-3.5 shrink-0 text-tertiary" />
            <span className="font-mono text-mono-sm">{folderLabelOf(folder)}</span>
          </span>
        )
      }
      why={line.steps === null ? undefined : t("queue.steps", line.steps)}
      time={<ExpectedTime at={line.endsAt} what="ends" />}
    />
  )
}

/** A run that waits for my yes: why, what changed in its plan, Approve and Remove. */
const ApprovalRow = ({
  line,
  run,
  context,
}: {
  readonly line: WaitingLine
  readonly run: RunSummary | undefined
  readonly context: ReasonContext
}) => {
  const t = useT(RunsWebMessages)
  const seen = useAtomValue(seenOfAtom(line.id))
  const approve = useApprove()
  const remove = useRemove()
  const mine = seen?.get(line.id)
  return (
    <div className="flex flex-col">
      <QueueRow
        id={line.id}
        run={run}
        mark={runMarkOf({ status: "queued", waitingForMe: true })}
        why={<ReasonLine id={line.id} reasons={line.reasons} context={context} />}
        controls={
          <>
            <Button
              size="sm"
              variant="primary"
              pending={mine === undefined}
              onClick={() => void approve(mine === undefined ? [] : [{ id: line.id, seen: mine }])}
            >
              {t("queue.approve")}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => void remove(line.id)}>
              {t("queue.remove")}
            </Button>
          </>
        }
      />
      {line.changes.length === 0 ? null : (
        <div className="pb-3 pl-12">
          <PlanChanges changes={line.changes} />
        </div>
      )}
    </div>
  )
}

/** A run up next: its place, why it waits, around when it starts; Retry when its target is mute. */
const UpNextRow = ({
  line,
  run,
  context,
}: {
  readonly line: WaitingLine
  readonly run: RunSummary | undefined
  readonly context: ReasonContext
}) => {
  const t = useT(RunsWebMessages)
  const retry = useAtomSet(setRunStartAtom, { mode: "promiseExit" })
  const mute = line.reasons.some((reason: HoldReason) => reason._tag === "Unreachable")
  const time = heldByMe(line.reasons) ? null : line.expected?._tag === "At" ? (
    <ExpectedTime at={line.expected.at} what="starts" />
  ) : line.expected?._tag === "Mine" ? null : (
    <ExpectedTime at={null} what="starts" />
  )
  return (
    <QueueRow
      id={line.id}
      run={run}
      mark={runMarkOf({ status: "queued" })}
      position={line.position}
      why={
        line.reasons.length === 0 ? (
          t("queue.starting")
        ) : (
          <ReasonLine id={line.id} reasons={line.reasons} context={context} />
        )
      }
      time={time}
      controls={
        mute ? (
          <Button
            size="sm"
            variant="secondary"
            icon={RotateCcw}
            onClick={async () =>
              tell(
                await retry({ payload: { id: line.id, start: { _tag: "InTurn" } } }),
                t("queue.retried"),
              )
            }
          >
            {t("queue.retry")}
          </Button>
        ) : undefined
      }
    />
  )
}

/** The three sections of a queue read at least once; greyed while it cannot be read again. */
const Sections = ({ view, stale }: { readonly view: QueueView; readonly stale: boolean }) => {
  const t = useT(RunsWebMessages)
  const sections = useQueueSections(view)
  const { byId, context } = useRunsById()
  const approve = useApprove()
  const pending = sections?.approval.filter((line) => line.changes.length === 0) ?? []
  const seen = useAtomValue(seenOfAtom(pending.map((line) => line.id).join(",")))
  if (sections === null) return null
  const { working, approval, upNext } = sections
  if (working.length === 0 && approval.length === 0 && upNext.length === 0) return null
  const open = (line: { readonly id: string }) => navigate(runRoute(line.id))
  return (
    <div
      aria-busy={stale}
      className={`flex flex-col gap-4 ${stale ? "pointer-events-none opacity-60" : ""}`}
    >
      {!view.ready ? (
        <Banner tone="neutral" icon={Hourglass}>
          {t("queue.notReady")}
        </Banner>
      ) : sections.paused ? (
        <Banner tone="neutral" icon={CirclePause}>
          {t("queue.paused")}
        </Banner>
      ) : sections.alonePaused ? (
        <Banner tone="neutral" icon={CirclePause}>
          {t("queue.alonePaused")}
        </Banner>
      ) : null}
      {working.length === 0 ? null : (
        <section className="flex flex-col gap-1">
          <SectionTitle
            title={t("queue.working")}
            count={t("queue.taken", { n: sections.taken, of: sections.atOnce })}
          />
          <List
            aria-label={t("queue.working")}
            items={working}
            getKey={(line) => line.id}
            onOpen={open}
            renderRow={(line) => <WorkingRow line={line} run={byId.get(line.id)} />}
          />
        </section>
      )}
      {approval.length === 0 ? null : (
        <section className="flex flex-col gap-1">
          <SectionTitle
            title={t("queue.approval")}
            count={String(approval.length)}
            right={
              pending.length === 0 ? undefined : (
                <Button
                  size="sm"
                  variant="secondary"
                  pending={seen === null}
                  onClick={() =>
                    void approve(
                      pending.flatMap((line) => {
                        const one = seen?.get(line.id)
                        return one === undefined ? [] : [{ id: line.id, seen: one }]
                      }),
                    )
                  }
                >
                  {t("queue.approveAll")}
                </Button>
              )
            }
          />
          <List
            aria-label={t("queue.approval")}
            items={approval}
            getKey={(line) => line.id}
            onOpen={open}
            renderRow={(line) => (
              <ApprovalRow line={line} run={byId.get(line.id)} context={context} />
            )}
          />
        </section>
      )}
      <section className="flex flex-col gap-1">
        <SectionTitle
          title={t("queue.upNext")}
          count={String(upNext.length)}
          right={
            sections.doneAt === null || upNext.length === 0 ? undefined : (
              <span className="text-small text-secondary tabular-nums">
                {t("queue.doneAround", { at: sections.doneAt })}
              </span>
            )
          }
        />
        {upNext.length === 0 ? (
          <p className="px-1 text-small text-secondary">{t("queue.empty")}</p>
        ) : (
          <List
            aria-label={t("queue.upNext")}
            items={upNext}
            getKey={(line) => line.id}
            onOpen={open}
            renderRow={(line) => (
              <UpNextRow line={line} run={byId.get(line.id)} context={context} />
            )}
          />
        )}
      </section>
    </div>
  )
}

/**
 * The queue, at the top of `/runs`: what was cut by a restart, then Working, Needs my go-ahead and
 * Up next, each line saying why it waits and around when it starts. Nothing when nothing works
 * nor waits.
 */
export const QueueBlock = () => {
  const t = useT(RunsWebMessages)
  const result = useAtomValue(queueAtom)
  const retry = useAtomRefresh(queueAtom)
  if (AsyncResult.isInitial(result)) {
    return (
      <div aria-hidden className="flex flex-col gap-1">
        <SectionTitle title={t("queue.upNext")} count="" />
        <SkeletonRow />
        <SkeletonRow />
        <SkeletonRow />
      </div>
    )
  }
  const previous = AsyncResult.isSuccess(result)
    ? Option.some(result.value)
    : Option.map(result.previousSuccess, (one) => one.value)
  const failed = AsyncResult.isFailure(result)
  return (
    <section aria-label={t("queue.label")} className="flex flex-col gap-4">
      <CutByRestart />
      {failed ? (
        <ErrorState
          size="section"
          title={t("queue.loadFailed")}
          message={<TextView text={causeTextOf(result.cause)} />}
          onRetry={retry}
        />
      ) : null}
      {Option.isNone(previous) ? null : <Sections view={previous.value} stale={failed} />}
    </section>
  )
}
