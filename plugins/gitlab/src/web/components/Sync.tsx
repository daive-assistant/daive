import { type DataSourceStatus, limitedTextOf } from "@daive/sdk/contracts"
import { TextView, useFormatters, useT, useText } from "@daive/sdk/i18n/react"
import { Banner, Button, ErrorState, SyncStatus, useNow } from "@daive/sdk/ui"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { WifiOff } from "lucide-react"
import { GitLabMessages } from "../../messages.ts"
import type { SyncCut } from "../../shared/model.ts"
import { refreshAtom, syncAtom } from "../data/gitlab.ts"
import { isUnreachable, type SyncSummary, syncSummaryOf } from "../model/list.ts"

/** How the reads of the list go, all its sources at once; `null` before one is opened. */
export const useSync = (): SyncSummary | null => syncSummaryOf(useAtomValue(syncAtom))

/**
 * Reads GitLab now: the synced merge requests, which every view filters. Nothing to wait for, the
 * status says how it went.
 */
export const useRefresh = () => {
  const statuses = useAtomValue(syncAtom)
  const refresh = useAtomSet(refreshAtom, { mode: "promiseExit" })
  return () => {
    for (const status of statuses) void refresh({ payload: { id: status.id } })
  }
}

/** "Synced 2 min ago" in the header, with a refresh. Calm: never a toast. */
export const SyncHeader = ({
  status,
  withRefresh = true,
}: {
  readonly status: SyncSummary | null
  /** Its own refresh icon; `false` when a "Refresh" button stands beside it. */
  readonly withRefresh?: boolean
}) => {
  const t = useT(GitLabMessages)
  const formatters = useFormatters()
  const text = useText()
  const now = useNow()
  const refresh = useRefresh()
  if (status === null) return null
  if (status.state === "reading") {
    return <SyncStatus tone="working" label={t("sync.reading")} />
  }
  if (status.state === "failing") {
    // The banner below says why and since when: the header only says that it fails.
    return (
      <SyncStatus
        tone="waiting"
        label={t("sync.failingShort")}
        onRefresh={withRefresh ? refresh : undefined}
        detail={status.message === null ? undefined : <TextView text={status.message} />}
      />
    )
  }
  if (status.state === "limited") {
    // GitLab goes well and gave an hour: said in words, calm, and "Refresh" still answers.
    return (
      <SyncStatus
        tone="waiting"
        label={text(limitedTextOf(status.nextAt, now, formatters))}
        onRefresh={withRefresh ? refresh : undefined}
        detail={status.message === null ? undefined : <TextView text={status.message} />}
      />
    )
  }
  return (
    <SyncStatus
      tone={status.readAt === null ? "neutral" : "success"}
      label={
        status.readAt === null
          ? t("sync.never")
          : t("sync.ok", { when: formatters.relativeTime(status.readAt, now) })
      }
      onRefresh={withRefresh ? refresh : undefined}
    />
  )
}

/**
 * Why a source fails, in a sentence: "GitLab is not answering", with "the list is from the last
 * read, 4 min ago" only when `read` (the rows shown come from a read), or the refusal's own
 * message.
 */
const FailureText = ({
  status,
  read,
}: {
  readonly status: DataSourceStatus
  readonly read: boolean
}) => {
  const t = useT(GitLabMessages)
  const formatters = useFormatters()
  const now = useNow()
  if (status.state === "limited") {
    // Why, and when it is read again: a wait, not an error.
    return (
      <>
        {status.message === null ? null : <TextView text={status.message} />}{" "}
        <TextView text={limitedTextOf(status.nextAt, now, formatters)} />
      </>
    )
  }
  if (!isUnreachable(status) && status.message !== null) return <TextView text={status.message} />
  return read && status.readAt !== null
    ? t("list.unreachableRead", { last: formatters.relativeTime(status.readAt, now) })
    : t("list.unreachable")
}

/**
 * The reads failing before any succeeded: no list, but what failed, why, "Retry", and the way to
 * the settings for a refusal. Never an empty list, which would tell me I have no merge request.
 */
export const SyncError = ({
  status,
  settingsHref,
}: {
  readonly status: DataSourceStatus
  readonly settingsHref: string
}) => {
  const t = useT(GitLabMessages)
  const refresh = useRefresh()
  return (
    <ErrorState
      title={t("list.notRead")}
      message={<FailureText status={status} read={false} />}
      onRetry={refresh}
      secondary={
        isUnreachable(status) ? undefined : (
          <Button variant="secondary" href={settingsHref}>
            {t("list.notConfigured.action")}
          </Button>
        )
      }
    />
  )
}

/**
 * The reads of the view shown failing: unreachable is a waiting banner, the list kept below,
 * retried by the header's "Refresh" (one button for one action); a refusal says why, with the way
 * to the settings. `read`: whether the rows come from a read, this run's or the last one kept.
 */
export const SyncBanner = ({
  status,
  settingsHref,
  read,
}: {
  readonly status: DataSourceStatus | null
  readonly settingsHref: string
  readonly read: boolean
}) => {
  const t = useT(GitLabMessages)
  if (status === null || status.state !== "failing") return null
  const unreachable = isUnreachable(status)
  return (
    <Banner
      tone={unreachable ? "waiting" : "danger"}
      icon={unreachable ? WifiOff : undefined}
      actions={
        unreachable ? undefined : (
          <Button size="sm" variant="secondary" href={settingsHref}>
            {t("list.notConfigured.action")}
          </Button>
        )
      }
    >
      <FailureText status={status} read={read} />
    </Banner>
  )
}

/**
 * The sync queries GitLab gave fewer merge requests of than it holds: said, with the way to the
 * settings, never a silent cut.
 */
export const SyncCutBanner = ({
  cut,
  settingsHref,
}: {
  readonly cut: ReadonlyArray<SyncCut>
  readonly settingsHref: string
}) => {
  const t = useT(GitLabMessages)
  if (cut.length === 0) return null
  return (
    <Banner
      tone="warning"
      actions={
        <Button size="sm" variant="secondary" href={settingsHref}>
          {t("list.notConfigured.action")}
        </Button>
      }
    >
      {cut.map((one) => (
        <p key={one.query}>
          {one.total === null
            ? t("list.cutUnknown", { query: one.query, read: one.read })
            : t("list.cut", { query: one.query, read: one.read, total: one.total })}
        </p>
      ))}
    </Banner>
  )
}
