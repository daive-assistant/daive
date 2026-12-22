import { isRunUnderWay, type RunSummary, type Text } from "@daive/sdk/contracts"
import { TextView, useT, useText } from "@daive/sdk/i18n/react"
import { Button, ConfirmDialog, Duration, SkeletonText, toast } from "@daive/sdk/ui"
import {
  causeTextOf,
  failureTextOf,
  hrefOf,
  markWordOf,
  runAtom,
  runMarkOf,
  StateMark,
  useLaunch,
  VerdictBadge,
  WORK_LOOK,
} from "@daive/sdk/web"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { Cause } from "effect"
import { AsyncResult } from "effect/reactivity"
import { ArrowUpRight, ChevronRight, RotateCcw } from "lucide-react"
import { type ReactNode, useEffect, useState } from "react"
import { TargetChip } from "../../catalog/index.ts"
import { SessionConversation } from "../../sessions/index.ts"
import { resumeRunAtom, sessionRunsAtom, stopRunAtom } from "../data/runs.ts"
import { RunsWebMessages } from "../messages.ts"
import { cardCountsOf, cardRunsOf, cardShownOf, tellOf } from "../model/runCard.ts"
import { againOf, asksMe, durationOf, movesOf, runRoute } from "../model/runsModel.ts"
import { DryRunBadge } from "./RunBadges.tsx"
import { useNow } from "./useNow.ts"
import { WaitList } from "./WaitView.tsx"

/**
 * How long a card answered `Launch` waits for its runs to show before it says they are no longer
 * kept: the runs and the answer come by two streams, in either order.
 */
const LOST_AFTER_MS = 3_000

/** "Launch again…": the launch dialog, prefilled with what was confirmed (the run read whole). */
const AgainButton = ({ id }: { readonly id: string }) => {
  const t = useT(RunsWebMessages)
  const result = useAtomValue(runAtom(id))
  const launch = useLaunch()
  const run = AsyncResult.isSuccess(result) ? result.value : null
  return (
    <Button
      variant="ghost"
      size="sm"
      icon={RotateCcw}
      disabled={run === null}
      onClick={() => {
        if (run !== null) launch(againOf(run))
      }}
    >
      {t("card.again")}
    </Button>
  )
}

/** Stop (after a confirm, as on its page) and Resume of one run of the card. */
const RunMoves = ({ run }: { readonly run: RunSummary }) => {
  const t = useT(RunsWebMessages)
  const stop = useAtomSet(stopRunAtom, { mode: "promiseExit" })
  const resume = useAtomSet(resumeRunAtom, { mode: "promiseExit" })
  const [confirmStop, setConfirmStop] = useState(false)
  const [resuming, setResuming] = useState(false)
  const moves = movesOf(run)
  const payload = { payload: { id: run.id } }
  return (
    <>
      {moves.resume && !run.paused ? (
        <Button
          variant="secondary"
          size="sm"
          pending={resuming}
          onClick={async () => {
            setResuming(true)
            const failed = failureTextOf(await resume(payload))
            setResuming(false)
            toast(
              failed === null
                ? { tone: "success", title: t("resumed") }
                : { tone: "danger", title: <TextView text={failed} /> },
            )
          }}
        >
          {t("resume")}
        </Button>
      ) : null}
      {moves.stop && isRunUnderWay(run.status) ? (
        <Button variant="ghost" size="sm" onClick={() => setConfirmStop(true)}>
          {t("stop")}
        </Button>
      ) : null}
      <ConfirmDialog
        open={confirmStop}
        onOpenChange={setConfirmStop}
        title={t("stopTitle")}
        body={t("stopBody")}
        confirmLabel={t("stop")}
        tone="danger"
        onConfirm={async () => {
          const exit = await stop(payload)
          if (exit._tag === "Failure") throw Cause.squash(exit.cause)
          toast({ tone: "neutral", title: t("stopped") })
        }}
        describeError={(cause) => <TextView text={causeTextOf(Cause.fail(cause))} />}
      />
    </>
  )
}

/** Its conversation, folded until I unfold it: mounted only then. */
const Peek = ({ session }: { readonly session: string }) => {
  const t = useT(RunsWebMessages)
  const [open, setOpen] = useState(false)
  const id = `peek-${session}`
  return (
    <div className="flex flex-col gap-1.5">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => setOpen(!open)}
        className="flex w-fit items-center gap-1 rounded-sm text-small font-medium text-secondary hover:text-primary focus-visible:outline-2 focus-visible:outline-focus"
      >
        <ChevronRight
          aria-hidden
          className={`size-3.5 transition-transform motion-reduce:transition-none ${open ? "rotate-90" : ""}`}
        />
        {open ? t("card.unpeek") : t("card.peek")}
      </button>
      {open ? (
        <div
          id={id}
          className="flex max-h-[32rem] min-h-48 flex-col overflow-hidden rounded-lg border border-default bg-surface"
        >
          <SessionConversation session={session} />
        </div>
      ) : null}
    </div>
  )
}

/**
 * One run of the card: its state in a word and an icon, its action and target, how long, Stop or
 * Resume and Open; under it, what it asks me (answered here), why it failed, its result, and
 * whether Claude read its end.
 */
const RunLine = ({ run, named }: { readonly run: RunSummary; readonly named: boolean }) => {
  const t = useT(RunsWebMessages)
  const text = useText()
  const now = useNow(isRunUnderWay(run.status))
  const duration = durationOf(run, now)
  const mark = runMarkOf(run)
  const [target, ...more] = Object.values(run.targets).flat()
  const tell = tellOf(run)
  const failed = run.status === "failed" || (run.status === "interrupted" && !run.paused)
  const why = run.status === "queued" ? (run.hold?.note ?? null) : null
  return (
    <li className="flex min-w-0 flex-col gap-1.5">
      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
        <StateMark {...mark} iconOnly />
        {named ? (
          <span className="font-medium text-primary">
            <TextView text={run.label} />
          </span>
        ) : null}
        {run.now === null ? null : (
          <span className="min-w-0 truncate text-secondary">
            <span aria-hidden className="mr-2 text-disabled">
              ·
            </span>
            <TextView text={run.now} />
          </span>
        )}
        {target === undefined ? null : (
          <TargetChip target={{ kind: target.kind, id: target.id }} label={target.label} />
        )}
        {more.length === 0 ? null : (
          <span className="text-tertiary">{t("moreTargets", { n: more.length })}</span>
        )}
        <span className="flex items-center gap-1 text-secondary tabular-nums">
          {text(markWordOf(mark))}
          {duration === null || run.status === "queued" ? null : (
            <>
              <span aria-hidden className="text-disabled">
                ·
              </span>
              <Duration ms={duration} />
            </>
          )}
        </span>
        {run.shadow === true ? <DryRunBadge /> : null}
        {run.result === null ? null : (
          <VerdictBadge verdict={run.result.verdict} byClaude={run.sessions.length > 0} />
        )}
        <span className="ml-auto flex items-center gap-1">
          <RunMoves run={run} />
          <a
            href={hrefOf(runRoute(run.id))}
            className="inline-flex items-center gap-1 rounded-sm px-1.5 text-small font-medium text-link hover:underline focus-visible:outline-2 focus-visible:outline-focus"
          >
            {t("open")}
            <ArrowUpRight aria-hidden className="size-3.5" />
          </a>
        </span>
      </div>
      {why === null ? null : (
        <p className="text-secondary">
          <TextView text={why} />
        </p>
      )}
      {asksMe(run) ? (
        <div className="rounded-lg border border-waiting-line bg-waiting-soft/40 p-2.5">
          <WaitList run={run} />
        </div>
      ) : null}
      {failed && run.error !== null ? (
        <p className={run.status === "failed" ? "text-danger" : "text-secondary"}>
          <TextView text={run.error} />
        </p>
      ) : null}
      {run.result === null || run.result.summary === "" ? null : (
        <p className="text-secondary">{run.result.summary}</p>
      )}
      {run.status === "failed" || tell !== null ? (
        <div className="flex flex-wrap items-center gap-2">
          {run.status === "failed" ? <AgainButton id={run.id} /> : null}
          {tell === null ? null : (
            <span className="ml-auto text-small text-tertiary">
              {tell === "told" ? t("card.told") : t("card.owed")}
            </span>
          )}
        </div>
      ) : null}
      {run.sessions[0] === undefined ? null : <Peek session={run.sessions[0]} />}
    </li>
  )
}

/** The frame of a card, in the waiting tone while one of its runs asks me. */
const Frame = ({
  label,
  asks,
  children,
}: {
  readonly label: string
  readonly asks: boolean
  readonly children: ReactNode
}) => (
  <section
    aria-label={label}
    data-testid="run-card"
    className={`flex flex-col gap-2.5 rounded-xl border bg-raised p-3 text-small shadow-xs ${asks ? "border-waiting-line" : "border-default"}`}
  >
    {children}
  </section>
)

/**
 * The runs Claude's launch card started, live, in the card's place: one line per run (its state,
 * Stop, Resume, Open), what a run asks me answered here, its conversation unfolded in place. A
 * batch says its states in one line, and past six runs folds those that ended well.
 */
export const RunCard = ({
  runs,
  label,
}: {
  readonly runs: ReadonlyArray<RunSummary>
  /** The action as it was named: the card's title. */
  readonly label: Text
}) => {
  const t = useT(RunsWebMessages)
  const text = useText()
  const action = text(label)
  const counts = cardCountsOf(runs)
  const states = counts
    .map(({ state, count }) => t("card.count", { count, state: text(WORK_LOOK[state].label) }))
    .join(" · ")
  const { shown, folded } = cardShownOf(runs)
  const many = runs.length > 1
  return (
    <Frame label={action} asks={runs.some(asksMe)}>
      {many ? (
        <header className="flex flex-wrap items-baseline gap-x-2">
          <h3 className="font-semibold text-primary">
            {t("card.runs", { action, count: runs.length })}
          </h3>
          <span className="text-secondary">{states}</span>
        </header>
      ) : null}
      <ul className="flex flex-col gap-2.5">
        {shown.map((run) => (
          <RunLine key={run.id} run={run} named={!many} />
        ))}
      </ul>
      {folded === 0 ? null : (
        <p className="text-tertiary">
          {t("card.count", { count: folded, state: text(WORK_LOOK.done.label) })}
        </p>
      )}
      {/* Said once per change of state, never every second. */}
      <p aria-live="polite" className="sr-only">
        {many ? states : states === "" ? "" : `${action} · ${states}`}
      </p>
    </Frame>
  )
}

/**
 * What the run a tool of a plugin launched to answer the call `call` asks of me (`LaunchedBy`'s
 * `tool`): its card, under the call that waits for it, while it asks. Nothing otherwise: the call's
 * line says it runs.
 */
export const CallAsks = ({
  session,
  call,
}: {
  readonly session: string
  /** The id of the call (`tool_use`). */
  readonly call: string
}) => {
  const result = useAtomValue(sessionRunsAtom(session))
  if (!AsyncResult.isSuccess(result)) return null
  const asking = cardRunsOf(result.value, session, call).filter(
    (run) => run.launchedBy._tag === "Session" && run.launchedBy.tool !== undefined && asksMe(run),
  )
  const [first] = asking
  return first === undefined ? null : <RunCard runs={asking} label={first.label} />
}

/**
 * The card of Claude's launch `card` once it launched, or before (`fallback`) when nothing of it
 * runs yet. `launched`: I answered Launch; its runs are then shown as they come, and a card whose
 * runs Daive no longer keeps says so, with the action's name.
 */
export const LaunchedRuns = ({
  session,
  card,
  label,
  launched,
  fallback,
}: {
  readonly session: string
  readonly card: string
  readonly label: Text
  readonly launched: boolean
  readonly fallback: ReactNode
}) => {
  const t = useT(RunsWebMessages)
  const result = useAtomValue(sessionRunsAtom(session))
  const runs = AsyncResult.isSuccess(result) ? cardRunsOf(result.value, session, card) : []
  const [late, setLate] = useState(false)
  const missing = launched && runs.length === 0
  useEffect(() => {
    if (!missing) return
    const timer = setTimeout(() => setLate(true), LOST_AFTER_MS)
    return () => clearTimeout(timer)
  }, [missing])
  if (runs.length > 0) return <RunCard runs={runs} label={label} />
  if (!launched) return fallback
  const action = <TextView text={label} />
  if (AsyncResult.isFailure(result) && !AsyncResult.isWaiting(result)) {
    return (
      <Frame label={t("card.loadFailed")} asks={false}>
        <p className="text-danger">{t("card.loadFailed")}</p>
      </Frame>
    )
  }
  if (!late) {
    return (
      <Frame label={t("card.loading")} asks={false}>
        <span role="status" aria-label={t("card.loading")}>
          <SkeletonText lines={1} />
        </span>
      </Frame>
    )
  }
  return (
    <Frame label={t("card.lost")} asks={false}>
      <p className="text-secondary">
        <span className="font-medium text-primary">{action}</span> · {t("card.lost")}
      </p>
    </Frame>
  )
}
