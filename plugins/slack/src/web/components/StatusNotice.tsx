import { TextView, useT } from "@daive/sdk/i18n/react"
import { Banner, Button, type Tone } from "@daive/sdk/ui"
import { hrefOf, NO_NAMES, reasonText } from "@daive/sdk/web"
import type { ReactNode } from "react"
import { SlackMessages } from "../../messages.ts"
import { channelSettingsRoute, type WatchView } from "../../shared/index.ts"
import type { startOf, WatchStatus } from "../model/watch.ts"

/** What keeps the channel from being read as I would have it, and what I can do; nothing else. */
export const StatusNotice = ({
  watch,
  status,
  start,
  now,
}: {
  readonly watch: WatchView
  readonly status: WatchStatus | null
  readonly start: ReturnType<typeof startOf>
  readonly now: number
}): ReactNode => {
  const t = useT(SlackMessages)
  const settings = hrefOf(channelSettingsRoute(watch.channel))
  const banner = (tone: Tone, words: ReactNode, action?: readonly [string, string]) => (
    <Banner
      tone={tone}
      actions={
        action === undefined ? undefined : (
          <Button size="sm" href={action[1]}>
            {action[0]}
          </Button>
        )
      }
    >
      {words}
    </Banner>
  )
  const runOf = (id: string) => [t("notice.openRun"), hrefOf(`/runs/${id}`)] as const
  const standing = () => {
    switch (status?._tag) {
      case "Left":
        return banner("warning", t("notice.left"))
      case "AgentGone":
        return banner("danger", t("notice.agentGone"), [t("notice.pickAgent"), settings])
      case "AgentUnfit":
        return banner("danger", t(`watch.${status.problem}`), [t("notice.pickAgent"), settings])
      case "Cut":
        return banner("warning", t("notice.cut"), runOf(status.run))
      case "Paused":
        return banner("neutral", t("notice.paused"))
      case "Skipped":
        return banner(
          "warning",
          <>
            {t("notice.skipped")}
            {status.note === null ? null : (
              <p className="text-small">
                <TextView text={status.note} />
              </p>
            )}
          </>,
          [t("notice.change"), settings],
        )
      case "Failed":
        return banner(
          "danger",
          <>
            {t("notice.failed")}
            {watch.brief === null
              ? null
              : ` ${t("notice.failed.brief", { at: watch.brief.at, now })}`}
          </>,
          runOf(status.run),
        )
      case "Held": {
        const { reason, forMe, count, run } = status
        // About to start: nothing holds it.
        if (reason === null && !forMe) return null
        return banner(
          forMe ? "waiting" : "neutral",
          <>
            {reason === null ? (
              t("notice.forMe")
            ) : (
              <TextView text={reasonText(reason, run, NO_NAMES)} />
            )}
            {count === 0 ? null : <p className="text-small">{t("status.Gathering", { count })}</p>}
          </>,
          runOf(run),
        )
      }
      default:
        return null
    }
  }
  const isOff = ["Left", "Paused", "AgentUnfit"].includes(status?._tag ?? "")
  return (
    <>
      {standing()}
      {start === null || isOff
        ? null
        : banner(start === "changed" ? "waiting" : "info", t(`notice.${start}`), [
            t(start === "changed" ? "notice.review" : "notice.letAlone"),
            settings,
          ])}
    </>
  )
}
