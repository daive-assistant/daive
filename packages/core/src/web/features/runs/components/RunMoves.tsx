import {
  ChecksMessages,
  launchableIn,
  liveTasksOf,
  type Run,
  RunMessages,
  WorkMessages,
} from "@daive/sdk/contracts"
import { TextView, useT } from "@daive/sdk/i18n/react"
import { Banner, Button, ConfirmDialog, IconButton, Menu, toast } from "@daive/sdk/ui"
import {
  catalogValueAtom,
  causeTextOf,
  failureTextOf,
  navigate,
  useLaunch,
  workAtom,
} from "@daive/sdk/web"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { Cause, type Exit } from "effect"
import { AsyncResult } from "effect/reactivity"
import {
  CirclePause,
  CircleSlash,
  Copy,
  Ellipsis,
  History,
  Hourglass,
  OctagonX,
  Pause,
  Pencil,
  Play,
  RotateCcw,
  ShieldCheck,
  ShieldQuestionMark,
  Square,
  X,
} from "lucide-react"
import { useState } from "react"
import {
  abandonRunAtom,
  dismissRunAtom,
  pauseRunAtom,
  resumeRunAtom,
  stopRunAtom,
} from "../data/runs.ts"
import { RunsWebMessages } from "../messages.ts"
import { isDryRun } from "../model/answers.ts"
import { againOf, asksMe, movesOf, queryOf } from "../model/runsModel.ts"
import { HoldBanner } from "./HoldBanner.tsx"
import { WaitList } from "./WaitView.tsx"

/** Says what happened, or why it did not, in a toast. */
const tell = (exit: Exit.Exit<unknown, unknown>, done: string) => {
  const failed = failureTextOf(exit)
  toast(
    failed === null
      ? { tone: "success", title: done }
      : { tone: "danger", title: <TextView text={failed} /> },
  )
}

/** A refusal of a confirmed move, as the dialog shows it. */
const describeRefusal = (cause: unknown) => <TextView text={causeTextOf(Cause.fail(cause))} />

/** What I can do on the run, in its header: pause, stop, abandon, run again, resume, and more. */
export const RunMoves = ({
  run,
  size = "md",
}: {
  readonly run: Run
  readonly size?: "sm" | "md"
}) => {
  const t = useT(RunsWebMessages)
  const catalog = useAtomValue(catalogValueAtom)
  const kind = catalog?.actionKinds.find((one) => one.kind === run.subject.kind)
  const editor = catalog === null ? undefined : launchableIn(catalog, run.subject)?.editor
  const moves = movesOf(run, kind ?? {})
  const launch = useLaunch()
  const [confirmStop, setConfirmStop] = useState(false)
  const [confirmAbandon, setConfirmAbandon] = useState(false)
  const stop = useAtomSet(stopRunAtom, { mode: "promiseExit" })
  const pause = useAtomSet(pauseRunAtom, { mode: "promiseExit" })
  const abandon = useAtomSet(abandonRunAtom, { mode: "promiseExit" })
  const resume = useAtomSet(resumeRunAtom, { mode: "promiseExit" })
  const dismiss = useAtomSet(dismissRunAtom, { mode: "promiseExit" })
  const payload = { payload: { id: run.id } }
  // What closes with the processes of its sessions, said on the button: no surprise.
  const tree = useAtomValue(workAtom({ _tag: "Run", id: run.id }))
  const background = AsyncResult.isSuccess(tree) ? liveTasksOf(tree.value.values()) : 0
  const tw = useT(WorkMessages)
  return (
    <>
      {moves.dismiss ? (
        <Button
          size={size}
          variant="ghost"
          icon={X}
          onClick={async () => tell(await dismiss(payload), t("dismissed"))}
        >
          {t("dismiss")}
        </Button>
      ) : null}
      {moves.pause ? (
        <Button
          size={size}
          variant="secondary"
          icon={Pause}
          onClick={async () => tell(await pause(payload), t("pausedToast"))}
        >
          {background > 0 ? tw("pauseWith", { count: background }) : t("pause")}
        </Button>
      ) : null}
      {moves.stop ? (
        <Button size={size} variant="secondary" icon={Square} onClick={() => setConfirmStop(true)}>
          {background > 0 ? tw("stopWith", { count: background }) : t("stop")}
        </Button>
      ) : null}
      {moves.abandon ? (
        <Button
          size={size}
          variant="secondary"
          icon={CircleSlash}
          onClick={() => setConfirmAbandon(true)}
        >
          {t("abandon")}
        </Button>
      ) : null}
      {moves.again ? (
        // A dry run's: the launch dialog, prefilled, launches it for real once its plan is made again.
        <Button
          size={size}
          variant="secondary"
          icon={RotateCcw}
          onClick={() => launch(againOf(run))}
        >
          {isDryRun(run.grant) ? t("runForReal") : t("again")}
        </Button>
      ) : null}
      {moves.resume ? (
        <Button
          size={size}
          variant="primary"
          icon={Play}
          onClick={async () => tell(await resume(payload), t("resumed"))}
        >
          {t("resume")}
        </Button>
      ) : null}
      <Menu
        align="end"
        aria-label={t("more")}
        trigger={<IconButton size={size} icon={Ellipsis} label={t("more")} variant="secondary" />}
        items={[
          {
            key: "copy",
            icon: Copy,
            label: t("copyId"),
            onSelect: () => void navigator.clipboard?.writeText(run.id),
          },
          {
            key: "runs",
            icon: History,
            label: t("seeActionRuns"),
            onSelect: () =>
              navigate(`/runs${queryOf({ tab: "all", kind: null, action: run.subject })}`),
          },
          ...(editor === undefined
            ? []
            : [
                {
                  key: "edit",
                  icon: Pencil,
                  label: t("editAction"),
                  onSelect: () => navigate(editor),
                },
              ]),
        ]}
      />
      <ConfirmDialog
        open={confirmStop}
        onOpenChange={setConfirmStop}
        title={t("stopTitle")}
        body={run.abandoning ? t("stopAbandonBody") : t("stopBody")}
        confirmLabel={t("stop")}
        tone="danger"
        onConfirm={async () => {
          const exit = await stop(payload)
          if (exit._tag === "Failure") throw Cause.squash(exit.cause)
          toast({ tone: "neutral", title: t("stopped") })
        }}
        describeError={describeRefusal}
      />
      <ConfirmDialog
        open={confirmAbandon}
        onOpenChange={setConfirmAbandon}
        title={t("abandonTitle")}
        body={kind?.cancels === true ? t("abandonBody") : t("abandonBodyPlain")}
        confirmLabel={t("abandon")}
        tone="danger"
        onConfirm={async () => {
          const exit = await abandon(payload)
          if (exit._tag === "Failure") throw Cause.squash(exit.cause)
          toast({ tone: "neutral", title: t("abandonAsked") })
        }}
        describeError={describeRefusal}
      />
    </>
  )
}

/**
 * "Check again": the checks of a run they failed run again on its folder as it is now, its body
 * never (`ResumeRun`).
 */
const CheckAgain = ({ run }: { readonly run: Run }) => {
  const t = useT(ChecksMessages)
  const resume = useAtomSet(resumeRunAtom, { mode: "promiseExit" })
  return (
    <Button
      variant="secondary"
      size="sm"
      icon={ShieldCheck}
      title={t("checkAgainHint")}
      onClick={async () => tell(await resume({ payload: { id: run.id } }), t("checkingAgain"))}
    >
      {t("checkAgain")}
    </Button>
  )
}

/** What stops it or what it waits for, each wait answered in place: interrupted, failed, waiting, queued. */
export const RunStateBanner = ({ run }: { readonly run: Run }) => {
  const t = useT(RunsWebMessages)
  switch (run.status) {
    case "interrupted":
      // My own pause: said plainly, not in the waiting tone.
      if (run.paused) {
        return (
          <Banner tone="neutral" icon={CirclePause}>
            <span className="font-medium">
              <TextView text={run.error ?? RunMessages.text("paused")} />
            </span>{" "}
            {t("pausedBody")}
          </Banner>
        )
      }
      return (
        <Banner tone="waiting" icon={CirclePause}>
          <span className="font-medium">
            {run.error === null ? t("interruptedTitle") : <TextView text={run.error} />}
          </span>{" "}
          {t("interruptedBody")}
        </Banner>
      )
    case "failed":
      return (
        <Banner
          tone="danger"
          icon={OctagonX}
          actions={movesOf(run).checkAgain ? <CheckAgain run={run} /> : undefined}
        >
          <span className="font-medium">{t("failedTitle")}</span>{" "}
          {run.error === null ? null : <TextView text={run.error} />}
        </Banner>
      )
    case "waiting": {
      // Waiting on nothing of mine (a kind's wait `forMe: false`): said in words, neutral.
      const forMe = asksMe(run)
      return (
        <Banner tone={forMe ? "waiting" : "neutral"} icon={forMe ? ShieldQuestionMark : Hourglass}>
          <span className="font-medium">{t(forMe ? "waitingTitle" : "waitingNotForMeTitle")}</span>
          <div className="mt-2">
            <WaitList run={run} />
          </div>
        </Banner>
      )
    }
    case "queued":
      return <HoldBanner run={run} />
    default:
      return null
  }
}
