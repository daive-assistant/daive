import type { ActivityWait, TargetActivity, TargetRef } from "@daive/sdk/contracts"
import { useT, useText } from "@daive/sdk/i18n/react"
import { ActivityBadgeView, type LucideIcon, type Tone } from "@daive/sdk/ui"
import { navigate } from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { Hand, ListChecks, MessageCircleQuestion, Pause, Send, ShieldQuestion } from "lucide-react"
import { activityKey, targetActivityAtom } from "../data/runs.ts"
import { RunsWebMessages } from "../messages.ts"
import { reasonText } from "../model/queueModel.ts"
import { runRoute } from "../model/runsModel.ts"

type Word =
  | "activityPermission"
  | "activityQuestion"
  | "activityPlan"
  | "activityConfirm"
  | "activityGoAhead"
  | "activityWaiting"
  | "activityRunning"
  | "activityHeld"

const WAITS: Readonly<Record<ActivityWait, { readonly icon: LucideIcon; readonly word: Word }>> = {
  permission: { icon: ShieldQuestion, word: "activityPermission" },
  question: { icon: MessageCircleQuestion, word: "activityQuestion" },
  plan: { icon: ListChecks, word: "activityPlan" },
  confirm: { icon: Send, word: "activityConfirm" },
}

/** Run ids the reason's sentence cannot name: the badge says it without them. */
const NO_NAMES = { labelOf: () => null, targetOf: () => null, cut: () => false }

/**
 * Its tone, icon and words: never told by the color alone. `sessions`: the sessions that work on
 * it, counted in words rather than "Running".
 */
const lookOf = (
  activity: TargetActivity,
): {
  readonly tone: Tone
  readonly icon: LucideIcon | undefined
  readonly word: Word | { readonly sessions: number }
} => {
  switch (activity.activity) {
    case "waiting": {
      if (activity.waitingFor !== null) return { tone: "waiting", ...WAITS[activity.waitingFor] }
      const word = activity.reason?._tag === "Approval" ? "activityGoAhead" : "activityWaiting"
      return { tone: "waiting", icon: Hand, word }
    }
    case "running":
      return {
        tone: "working",
        icon: undefined,
        word:
          activity.sessions.length === 0
            ? "activityRunning"
            : { sessions: activity.sessions.length },
      }
    case "held":
      return { tone: "neutral", icon: Pause, word: "activityHeld" }
  }
}

/**
 * `Host.ActivityBadge`: what Daive does on a target now, in words: the sessions its runs opened and
 * what they wait for, a run that waits for me, or why the queue holds one; nothing when nothing
 * runs. A click opens the session behind it, else its latest run.
 */
export const ActivityBadge = ({ target }: { readonly target: TargetRef }) => {
  const t = useT(RunsWebMessages)
  const show = useText()
  const activity = useAtomValue(targetActivityAtom(activityKey(target)))
  if (activity === undefined) return null
  const [session] = activity.sessions
  const [latest] = activity.runs
  const look = lookOf(activity)
  const reason = activity.reason
  return (
    <ActivityBadgeView
      tone={look.tone}
      icon={look.icon}
      label={
        typeof look.word === "string"
          ? t(look.word)
          : t("activityWorking", { n: look.word.sessions })
      }
      title={
        reason === null || activity.activity !== "held"
          ? undefined
          : show(reasonText(reason, latest ?? "", NO_NAMES))
      }
      onClick={
        session !== undefined
          ? () => navigate(`/sessions/${encodeURIComponent(session)}`)
          : latest !== undefined
            ? () => navigate(runRoute(latest))
            : undefined
      }
    />
  )
}
