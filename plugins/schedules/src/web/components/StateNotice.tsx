import { FAILURES_BEFORE_FALL_BACK, issueText, type Text } from "@daive/sdk/contracts"
import { TextView, useFormatters, useT, useText } from "@daive/sdk/i18n/react"
import { Banner, Button } from "@daive/sdk/ui"
import { hrefOf } from "@daive/sdk/web"
import type { ReactNode } from "react"
import { ScheduleMessages } from "../../messages.ts"
import { editRoute } from "../../shared/routes.ts"
import type { ScheduleEntry } from "../../shared/rpcs.ts"
import type { ScheduleState } from "../model/state.ts"
import { STATE_LOOK } from "./StateBadge.tsx"
import type { ScheduleActions } from "./useScheduleActions.tsx"
import type { ScheduleWorld } from "./world.ts"

/** Why the schedule does not run as it says, and what lifts it; nothing while it runs. */
export const StateNotice = ({
  lastFailure,
  entry,
  state,
  world,
  actions,
}: {
  /** The error of the last of its failures in a row, once its runs are read. */
  readonly lastFailure: Text | null
  readonly entry: ScheduleEntry
  readonly state: ScheduleState
  readonly world: ScheduleWorld
  readonly actions: ScheduleActions
}) => {
  const t = useT(ScheduleMessages)
  const text = useText()
  const f = useFormatters()
  const { launchable, rule } = world.contextOf(entry)
  const button = (label: string, press: (() => void) | string) => (
    <Button
      size="sm"
      variant="secondary"
      {...(typeof press === "string" ? { href: hrefOf(press) } : { onClick: press })}
    >
      {label}
    </Button>
  )
  const [body, action] = ((): readonly [ReactNode, ReactNode] => {
    switch (state) {
      case "unreadable":
        return [
          <span key="issues" className="flex flex-col gap-1">
            {entry.issues.map((issue, index) => (
              <TextView key={index} text={issueText(issue)} />
            ))}
            <span>{t("say.unreadable")}</span>
          </span>,
          null,
        ]
      case "gone":
        return [t("say.gone"), button(t("pane.forget"), actions.remove)]
      case "actionGone":
        return [
          t("say.actionGone", { action: entry.document?.action ?? "" }),
          button(t("pane.pickAnother"), editRoute(entry.name)),
        ]
      case "needsFolder":
        return [
          t("say.needsFolder", {
            repo: entry.document?.workspace?.repo ?? entry.document?.workspace?.name ?? "",
          }),
          button(t("pane.pickWorkspace"), actions.turnOn),
        ]
      case "offHere":
        return [t("say.offHere"), button(t("list.turnOn"), actions.turnOn)]
      case "paused": {
        const from = entry.here?.from ?? null
        return [
          from === null ? t("say.pausedForever") : t("say.pausedUntil", { until: f.date(from) }),
          button(t("pane.resume"), actions.resume),
        ]
      }
      case "needsApproval": {
        const editor = launchable?.editor
        return [
          launchable?.waitsAlone === undefined ? null : <TextView text={launchable.waitsAlone} />,
          editor === undefined ? null : button(t("pane.reviewApprove"), editor),
        ]
      }
      case "fellBack": {
        const run = rule?.fellBack?.run
        return [
          lastFailure === null
            ? t("say.fellBack", { n: FAILURES_BEFORE_FALL_BACK })
            : t("say.fellBackLast", { n: FAILURES_BEFORE_FALL_BACK, reason: text(lastFailure) }),
          run === undefined ? null : button(t("pane.openRun"), `/runs/${run}`),
        ]
      }
      default:
        return [null, null]
    }
  })()
  if (body === null) return null
  const look = STATE_LOOK[state]
  return (
    <Banner tone={look.tone === "working" ? "info" : look.tone} icon={look.icon} actions={action}>
      {body}
    </Banner>
  )
}
