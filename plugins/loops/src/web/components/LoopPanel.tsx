import { isEnded, type Run } from "@daive/sdk/contracts"
import { useFormatters, useT } from "@daive/sdk/i18n/react"
import {
  AsyncContent,
  Button,
  Elapsed,
  EmptyState,
  InlineNotice,
  ProgressBar,
  SkeletonText,
  Tooltip,
  useNow,
  WorkingEdge,
} from "@daive/sdk/ui"
import { Countdown, loadableOf, useFailureText, useShortcut } from "@daive/sdk/web"
import { useAtomRefresh, useAtomSet, useAtomValue } from "@effect/atom-react"
import { Clock, FastForward } from "lucide-react"
import { useState } from "react"
import { LoopsMessages } from "../../messages.ts"
import {
  activeMs,
  countedRounds,
  isPlan,
  type LoopPlan,
  type LoopView,
  planOf,
  spentUsd,
} from "../../shared/loop.ts"
import type { Until } from "../../shared/until.ts"
import { loopRunAtom, orderLoopAtom } from "../data/atoms.ts"
import { type Column, emptyCopyOf, endingOf, type Live, liveOf, valueText } from "../model/pulse.ts"
import { MarkView } from "./MarkView.tsx"
import { Pulse } from "./Pulse.tsx"
import { RoundList } from "./RoundList.tsx"

/** The inputs of a loop's run, read; `null` when they no longer read (the body refused them). */
export const planOfRun = (run: Pick<Run, "inputs">): LoopPlan | null => {
  const plan = planOf(run.inputs)
  return isPlan(plan) ? plan : null
}

/** The three bounds of a loop, each a bar: rounds that count, hours of work, dollars spent. */
const Bounds = ({ plan, loop }: { readonly plan: LoopPlan; readonly loop: LoopView }) => {
  const t = useT(LoopsMessages)
  const f = useFormatters()
  // What moves (the hours while a round works) lives here, not in the whole panel.
  const now = useNow()
  const rounds = countedRounds(loop)
  const roundsOf = plan.rounds + loop.more.rounds
  const worked = activeMs(loop, now)
  const hoursOf = plan.hours + loop.more.hours
  const spent = spentUsd(loop)
  const dollarsOf = plan.dollars + loop.more.dollars
  const bars = [
    {
      key: "rounds",
      value: rounds,
      max: roundsOf,
      label: t("progress.rounds", { n: rounds, of: roundsOf }),
    },
    {
      key: "hours",
      value: worked,
      max: hoursOf * 3_600_000,
      label: t("progress.hours", { worked: f.duration(worked), of: hoursOf }),
    },
    {
      key: "dollars",
      value: spent,
      max: dollarsOf,
      label: t("progress.dollars", { spent, of: dollarsOf }),
    },
  ]
  return (
    <div className="grid grid-cols-1 gap-3 @md:grid-cols-3">
      {bars.map((bar) => (
        <div key={bar.key} className="flex flex-col gap-1">
          <span className="text-small text-secondary tabular-nums">{bar.label}</span>
          <ProgressBar value={bar.value} max={bar.max} label={bar.label} />
        </div>
      ))}
    </div>
  )
}

/** What the loop does now: a round at work, a rest and its countdown, with `Round now`. */
const LiveLine = ({ run, live }: { readonly run: string; readonly live: Live }) => {
  const t = useT(LoopsMessages)
  const f = useFormatters()
  const order = useAtomSet(orderLoopAtom, { mode: "promiseExit" })
  const failure = useFailureText()
  const [refused, setRefused] = useState<string | null>(null)
  const resting = live._tag === "Resting"
  const roundNow = async () => {
    setRefused(null)
    const exit = await order({ payload: { run, order: "now" } })
    setRefused(failure(exit))
  }
  useShortcut(
    {
      id: "loops.roundNow",
      keys: ["n"],
      scope: "target",
      group: LoopsMessages.text("shortcut.group"),
      label: LoopsMessages.text("live.roundNow"),
      run: () => {
        if (resting) void roundNow()
      },
    },
    [resting, run],
  )
  if (live._tag === "Starting") {
    return <p className="text-small text-secondary">{t("now.start")}</p>
  }
  if (live._tag === "Working") {
    return (
      <p className="flex items-center gap-2 text-small text-secondary">
        <MarkView look={live.newTack ? "newTack" : "working"} />
        <span className="tabular-nums">{t("round.label", { n: live.n })}</span>
        <Elapsed from={live.since} className="tabular-nums" />
      </p>
    )
  }
  const reason =
    live.why === "beside" ? (
      t("live.beside")
    ) : live.why === "claude" ? (
      t("live.claude", { at: f.time(live.until) })
    ) : (
      <>
        {t(live.why === "retry" ? "live.retry" : live.why === "hands" ? "live.hands" : "live.next")}{" "}
        <Tooltip content={t("live.onlyWhileRunning")}>
          <span className="underline decoration-dotted underline-offset-2">
            <Countdown at={live.until} />
          </span>
        </Tooltip>
        <span className="sr-only">{t("live.onlyWhileRunning")}</span>
      </>
    )
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <span className="flex items-center gap-2 text-small text-secondary">
        <Clock aria-hidden className="size-3.5 shrink-0" />
        <span className="text-primary">{t("live.waiting")}</span>
        <span>·</span>
        <span>{reason}</span>
      </span>
      <Button
        variant="secondary"
        size="sm"
        icon={FastForward}
        shortcut="N"
        onClick={() => void roundNow()}
      >
        {t("live.roundNow")}
      </Button>
      {refused === null ? null : <span className="text-small text-danger">{refused}</span>}
    </div>
  )
}

/** How the run ended, in one sentence; nothing while it runs. */
const EndingLine = ({
  run,
  plan,
  loop,
}: {
  readonly run: Run
  readonly plan: LoopPlan | null
  readonly loop: LoopView
}) => {
  const t = useT(LoopsMessages)
  const f = useFormatters()
  const ending = endingOf(plan, loop, run.status, run.endedAt ?? run.updatedAt)
  if (ending === null) return null
  const until = plan?.until ?? null
  const text = (() => {
    switch (ending._tag) {
      case "AlreadyGood":
        return t("end.alreadyGood")
      case "Done":
        return ending.from === null || ending.to === null
          ? t("end.doneNoValue", {
              rounds: ending.rounds,
              duration: f.duration(ending.ms),
              usd: ending.usd,
            })
          : t("end.done", {
              from: valueText(until, ending.from),
              to: valueText(until, ending.to),
              rounds: ending.rounds,
              duration: f.duration(ending.ms),
              usd: ending.usd,
            })
      case "Watched":
        return t("end.watched", {
          duration: f.duration(ending.ms),
          did: ending.did,
          rounds: ending.rounds,
        })
      case "Stopped":
        return ending.value === null
          ? t("end.stoppedNoValue")
          : t("end.stopped", { value: valueText(until, ending.value) })
      case "Cut":
        return t("end.cut", { n: ending.n })
    }
  })()
  return <p className="text-body font-medium text-primary">{text}</p>
}

/** The loop itself, once read: what it does now, its pulse, its rounds, its bounds. */
const LoopBody = ({
  run,
  plan,
  loop,
}: {
  readonly run: Run
  readonly plan: LoopPlan | null
  readonly loop: LoopView
}) => {
  const t = useT(LoopsMessages)
  const until: Until | null = plan?.until ?? null
  const ended = isEnded(run.status)
  const live = ended ? null : liveOf(loop)
  const [picked, setPicked] = useState<{ readonly key: string; readonly at: number } | null>(null)
  const pick = (column: Column) => setPicked({ key: column.key, at: Date.now() })
  const isolated = run.placement.checkout?._tag === "Isolated"
  return (
    <div className="flex flex-col gap-4">
      <EndingLine run={run} plan={plan} loop={loop} />
      {emptyCopyOf(plan, loop, isolated) ? (
        <InlineNotice tone="warning">{t("end.emptyCopy")}</InlineNotice>
      ) : null}
      {loop.beats.length === 0 ? null : (
        <div className="relative rounded-lg p-2">
          {live?._tag === "Working" ? <WorkingEdge /> : null}
          <Pulse loop={loop} until={until} onPick={pick} />
        </div>
      )}
      {live === null ? null : <LiveLine run={run.id} live={live} />}
      {loop.beats.length === 0 ? null : (
        <RoundList run={run.id} loop={loop} until={until} picked={picked} />
      )}
      {plan === null ? null : <Bounds plan={plan} loop={loop} />}
    </div>
  )
}

/**
 * The panel of a loop's run, at the top of its page (`runPage.panelFirst`): its pulse, what it
 * does now with `Round now`, its rounds and its three bounds. No Stop and no Pause: they are the
 * core's. Queued, it shows nothing; read, then gone, it says the rounds are no longer kept.
 */
export const LoopPanel = ({ run }: { readonly run: Run }) => {
  const t = useT(LoopsMessages)
  const atom = loopRunAtom(run.id)
  const result = useAtomValue(atom)
  const retry = useAtomRefresh(atom)
  if (run.status === "queued" || run.status === "preparing") return null
  const plan = planOfRun(run)
  return (
    <section aria-label={t("panel.label")} className="@container flex flex-col gap-4">
      <AsyncContent
        state={loadableOf(result)}
        skeleton={<SkeletonText lines={3} />}
        errorTitle={t("panel.error")}
        onRetry={retry}
      >
        {(loop) =>
          loop !== null ? (
            <LoopBody run={run} plan={plan} loop={loop} />
          ) : isEnded(run.status) ? (
            <EmptyState title={t("panel.gone")} />
          ) : (
            <p className="text-small text-secondary">{t("now.start")}</p>
          )
        }
      </AsyncContent>
    </section>
  )
}
