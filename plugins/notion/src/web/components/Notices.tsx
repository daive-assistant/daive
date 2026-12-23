import { TextView, useT } from "@daive/sdk/i18n/react"
import { Banner, Button, useNow } from "@daive/sdk/ui"
import { hrefOf, VaultButton } from "@daive/sdk/web"
import {
  CircleX,
  CloudOff,
  EyeOff,
  Hourglass,
  KeyRound,
  Lock,
  Settings,
  TriangleAlert,
} from "lucide-react"
import type { ReactNode } from "react"
import { NotionMessages } from "../../messages.ts"
import { type FollowState, PLUGIN_ID, type ReadFailure, ROWS_AT_MOST } from "../../shared/index.ts"
import { noticeOf } from "../model/list.ts"
import { ReadingIcon } from "./looks.tsx"

/** What the page says above the rows, or above a page's text: one sentence, one thing to do. */

/** Where the plugin's settings are: the token, the pace, the writes. */
const SETTINGS_HREF = hrefOf(`/settings/plugins/${PLUGIN_ID}`)

export const OpenSettings = ({ primary = false }: { readonly primary?: boolean }) => {
  const t = useT(NotionMessages)
  return (
    <Button
      variant={primary ? "primary" : "secondary"}
      size={primary ? "md" : "sm"}
      icon={Settings}
      href={SETTINGS_HREF}
    >
      {t("action.openSettings")}
    </Button>
  )
}

/**
 * Why what is shown may be old. `name` is what cannot be read any more, `readAt` when what is
 * shown was read, `of` whether that is a list of rows or one page.
 */
export const FailureNotice = ({
  failure,
  readAt,
  name,
  of,
}: {
  readonly failure: ReadFailure
  readonly readAt: number | null
  readonly name: string
  readonly of: "rows" | "page"
}): ReactNode => {
  const t = useT(NotionMessages)
  const now = useNow()
  const notice = noticeOf(failure, readAt, now)
  switch (notice._tag) {
    case "Refused":
      return (
        <Banner tone="danger" icon={KeyRound} actions={<OpenSettings />}>
          {t("state.refused")}
        </Banner>
      )
    case "Connection":
      return (
        <Banner tone="danger" icon={KeyRound} actions={<OpenSettings />}>
          {t("state.connectionToken")}
        </Banner>
      )
    case "Vault":
      return (
        <Banner
          tone="waiting"
          icon={Lock}
          actions={<VaultButton size="sm">{t("state.openVault")}</VaultButton>}
        >
          <TextView text={notice.message} />
        </Banner>
      )
    case "Limited":
      return (
        <Banner tone="waiting" icon={Hourglass}>
          {notice.inMs === null ? (
            <TextView text={failure.message} />
          ) : (
            t("state.limited", { inMs: notice.inMs })
          )}
        </Banner>
      )
    case "Offline":
      return (
        <Banner tone="waiting" icon={CloudOff}>
          {notice.at === null
            ? t("state.offlineNever")
            : t(of === "rows" ? "state.offline" : "state.offlinePage", { at: notice.at })}
        </Banner>
      )
    case "Gone":
      return (
        <Banner tone="warning" icon={EyeOff}>
          {t("state.gone", { name })}
        </Banner>
      )
    case "Failed":
      return (
        <Banner tone="danger" icon={CircleX}>
          <TextView text={notice.message} />
        </Banner>
      )
  }
}

/** The state of the database shown: its first read, a property gone, too many rows. */
export const FollowNotices = ({
  state,
  onEdit,
}: {
  readonly state: FollowState
  readonly onEdit: () => void
}) => {
  const t = useT(NotionMessages)
  return (
    <>
      {state.reading && state.failure === null ? (
        <Banner tone="info" icon={ReadingIcon}>
          {t("state.reading", { name: state.follow.name, count: state.rows })}
        </Banner>
      ) : null}
      {state.gone.map((use) => (
        <Banner
          key={use}
          tone="warning"
          icon={TriangleAlert}
          actions={
            <Button size="sm" variant="secondary" onClick={onEdit}>
              {t("state.pickProperty")}
            </Button>
          }
        >
          {t("state.propertyGone", { use })}
        </Banner>
      ))}
      {state.cut ? <Banner tone="info">{t("state.cut", { max: ROWS_AT_MOST })}</Banner> : null}
    </>
  )
}
