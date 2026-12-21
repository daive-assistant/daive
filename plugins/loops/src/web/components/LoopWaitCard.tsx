import type { KindWait, RunSummary } from "@daive/sdk/contracts"
import { TextView, useFormatters, useT, useText } from "@daive/sdk/i18n/react"
import { Badge, Button } from "@daive/sdk/ui"
import {
  Countdown,
  hrefOf,
  runAtom,
  SessionLink,
  useFailureText,
  useShortcut,
} from "@daive/sdk/web"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { CircleAlert, MessageSquare, Play } from "lucide-react"
import { useState } from "react"
import { LoopsMessages } from "../../messages.ts"
import { LOOP_LIMITS } from "../../shared/limits.ts"
import type { LoopPlan, LoopView, Round } from "../../shared/loop.ts"
import { loopRunAtom, orderLoopAtom } from "../data/atoms.ts"
import { bestOf, valueText } from "../model/pulse.ts"
import { planOfRun } from "./LoopPanel.tsx"

/** The id of the wait a loop asks me with (`scope.wait({ id: "ask" })`). */
const ASK = "ask"

/** Any other wait of a loop (a rest, my last message, the conversation beside): its reason, and when it ends. */
const RestWait = ({ wait }: { readonly wait: KindWait }) => (
  <span className="flex flex-wrap items-center gap-x-2">
    <TextView text={wait.reason} />
    {wait.until === null ? null : (
      <span className="text-small text-secondary">
        <Countdown at={wait.until} />
      </span>
    )}
  </span>
)

/** Why the loop waits for me, in its detail sentence (« La main me revient »). */
const AskDetail = ({ plan, loop }: { readonly plan: LoopPlan | null; readonly loop: LoopView }) => {
  const t = useT(LoopsMessages)
  const text = useText()
  const ask = loop.ask
  if (ask === null) return null
  const until = plan?.until ?? null
  switch (ask.why) {
    case "stalled": {
      const best = bestOf(loop, until)
      return (
        <>
          <p>
            {best === null
              ? t("ask.stalled.noBest")
              : t("ask.stalled.detail", { best: valueText(until, best.value), n: best.n })}
          </p>
          <p className="text-secondary">{t("ask.stalled.help")}</p>
        </>
      )
    }
    case "bound":
      return (
        <p>
          {ask.detail === "hours"
            ? t("ask.bound.hours.detail", { n: LOOP_LIMITS.goOn.hours })
            : ask.detail === "dollars"
              ? t("ask.bound.dollars.detail", { n: LOOP_LIMITS.goOn.dollars })
              : t("ask.bound.rounds.detail", { n: LOOP_LIMITS.goOn.rounds })}
        </p>
      )
    case "stuck": {
      if (ask.detail === "failed") {
        const failed = loop.beats.filter(
          (beat): beat is Round => beat._tag === "Round" && beat.mark === "failed",
        )
        const reason = failed.at(-1)?.error
        return (
          <p>
            {t("ask.stuck.failed", {
              n: LOOP_LIMITS.retryMinutes.length,
              reason: reason == null ? "" : text(reason),
            })}
          </p>
        )
      }
      return ask.words === null ? (
        <p>{t("ask.stuck.blocked")}</p>
      ) : (
        <p className="flex flex-wrap items-baseline gap-2">
          <span>“{ask.words}”</span>
          <Badge>{t("list.claudesWords")}</Badge>
        </p>
      )
    }
    case "measure":
      return (
        <p>
          {ask.detail === "noNumber"
            ? t("ask.measure.noNumber", {
                words: until === null ? "" : until.words,
              })
            : ask.detail === "timedOut"
              ? t("ask.measure.timedOut")
              : ask.detail === "refused"
                ? t("ask.measure.refused")
                : t("ask.measure.notStarted")}
        </p>
      )
    case "stopped":
      return <p>{t("ask.stopped.detail")}</p>
  }
}

/** The card of a loop that waits for me: why, the conversation, and `Go on` (`Mod+Enter`). */
const AskCard = ({ run, wait }: { readonly run: RunSummary; readonly wait: KindWait }) => {
  const t = useT(LoopsMessages)
  const f = useFormatters()
  const loopResult = useAtomValue(loopRunAtom(run.id))
  const runResult = useAtomValue(runAtom(run.id))
  const loop = AsyncResult.isSuccess(loopResult) ? loopResult.value : null
  const plan = AsyncResult.isSuccess(runResult) ? planOfRun(runResult.value) : null
  const order = useAtomSet(orderLoopAtom, { mode: "promiseExit" })
  const failure = useFailureText()
  const [refused, setRefused] = useState<string | null>(null)
  const [sending, setSending] = useState(false)
  const goOn = async () => {
    if (sending) return
    setSending(true)
    setRefused(null)
    const exit = await order({ payload: { run: run.id, order: "goOn" } })
    setRefused(failure(exit))
    setSending(false)
  }
  useShortcut(
    {
      id: `loops.goOn.${run.id}`,
      keys: ["mod+enter"],
      scope: "target",
      group: LoopsMessages.text("shortcut.group"),
      label: LoopsMessages.text("ask.goOn"),
      run: () => void goOn(),
    },
    [run.id, sending],
  )
  const session = loop?.session ?? null
  return (
    <div className="flex w-full min-w-0 flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="flex items-center gap-2 font-medium text-primary">
          <CircleAlert aria-hidden className="size-4 shrink-0 text-waiting" />
          <TextView text={wait.reason} />
        </span>
        <Badge tone="waiting">{t("ask.needsMe")}</Badge>
      </div>
      <div className="flex flex-col gap-1 text-small text-primary">
        {loop === null ? (
          <p className="text-secondary">{t("ask.unread")}</p>
        ) : (
          <AskDetail plan={plan} loop={loop} />
        )}
        <p className="text-caption text-secondary">{f.dateTime(wait.since)}</p>
      </div>
      <div className="flex flex-wrap items-center justify-end gap-2">
        {session === null ? null : (
          <>
            <span className="mr-auto text-small">
              <SessionLink session={session} />
            </span>
            <Button
              variant="secondary"
              size="sm"
              icon={MessageSquare}
              href={hrefOf(`/sessions/${encodeURIComponent(session)}`)}
            >
              {t("list.open")}
            </Button>
          </>
        )}
        <Button
          variant="primary"
          size="sm"
          icon={Play}
          shortcut="Mod+Enter"
          showShortcut
          pending={sending}
          onClick={() => void goOn()}
        >
          {t("ask.goOn")}
        </Button>
      </div>
      {refused === null ? null : <p className="text-small text-danger">{refused}</p>}
    </div>
  )
}

/**
 * A wait of a loop where the core lists what a run waits on: the card of « La main me revient »
 * when it waits for me (only `Go on` goes on), else the wait's reason and its countdown.
 */
export const LoopWaitCard = ({
  run,
  wait,
}: {
  readonly run: RunSummary
  readonly wait: KindWait
}) => (wait.id === ASK ? <AskCard run={run} wait={wait} /> : <RestWait wait={wait} />)
