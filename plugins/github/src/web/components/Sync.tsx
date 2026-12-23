import { type DataSourceStatus, limitedTextOf } from "@daive/sdk/contracts"
import { TextView, useFormatters, useT, useText } from "@daive/sdk/i18n/react"
import { Banner, Button, ErrorState, SyncStatus, useNow } from "@daive/sdk/ui"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { Hourglass, ShieldAlert, WifiOff } from "lucide-react"
import { GitHubMessages } from "../../messages.ts"
import type { HourlyLimit, SyncCut } from "../../shared/model.ts"
import { issuesSyncAtom, refreshAtom, syncAtom } from "../data/github.ts"
import { isUnreachable, type SyncSummary, syncSummaryOf } from "../model/list.ts"

/** The two lists, each its own data source. */
export type Listed = "pullRequests" | "issues"

const SOURCES = { pullRequests: syncAtom, issues: issuesSyncAtom } as const

/** How the reads of a list go; `null` before its source is opened. */
export const useSync = (of: Listed): SyncSummary | null => syncSummaryOf(useAtomValue(SOURCES[of]))

/**
 * Reads GitHub now: the copied pull requests, or issues. Nothing to wait for, the status says how
 * it went.
 */
export const useRefresh = (of: Listed) => {
  const statuses = useAtomValue(SOURCES[of])
  const refresh = useAtomSet(refreshAtom, { mode: "promiseExit" })
  return () => {
    for (const status of statuses) void refresh({ payload: { id: status.id } })
  }
}

/** "Synced 2 min ago" in the header, beside its Refresh. Calm: never a toast. */
export const SyncHeader = ({ status }: { readonly status: SyncSummary | null }) => {
  const t = useT(GitHubMessages)
  const formatters = useFormatters()
  const text = useText()
  const now = useNow()
  if (status === null) return null
  const detail = status.message === null ? undefined : <TextView text={status.message} />
  switch (status.state) {
    case "reading":
      return <SyncStatus tone="working" label={t("sync.reading")} />
    case "failing":
      // The banner below says why and since when: the header only says that it fails.
      return <SyncStatus tone="waiting" label={t("sync.failingShort")} detail={detail} />
    case "limited":
      // GitHub goes well and gave an hour: said in words, calm, and "Refresh" still answers.
      return (
        <SyncStatus
          tone="waiting"
          label={text(limitedTextOf(status.nextAt, now, formatters))}
          detail={detail}
        />
      )
    default:
      return (
        <SyncStatus
          tone={status.readAt === null ? "neutral" : "success"}
          label={
            status.readAt === null
              ? t("sync.never")
              : t("sync.ok", { when: formatters.relativeTime(status.readAt, now) })
          }
        />
      )
  }
}

/**
 * Why a source fails, in a sentence: "GitHub is not answering", with "the list is from the last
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
  const t = useT(GitHubMessages)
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
 * the settings for a refusal. Never an empty list, which would tell me I have none.
 */
export const SyncError = ({
  of,
  status,
  settingsHref,
}: {
  readonly of: Listed
  readonly status: DataSourceStatus
  readonly settingsHref: string
}) => {
  const t = useT(GitHubMessages)
  const refresh = useRefresh(of)
  return (
    <ErrorState
      title={t(`list.notRead.${of}`)}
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
  const t = useT(GitHubMessages)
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
 * GitHub's hourly limit almost used: the copy waits for its hour, which is no failure. And what
 * GitHub refused to the token among the results of the searches.
 */
export const LimitBanner = ({
  limit,
  refused = 0,
}: {
  readonly limit: HourlyLimit | null
  readonly refused?: number
}) => {
  const t = useT(GitHubMessages)
  const f = useFormatters()
  return (
    <>
      {limit === null ? null : (
        <Banner tone="waiting" icon={Hourglass}>
          {t(limit.spent ? "sync.limitSpent" : "sync.limitNear", { time: f.time(limit.resetAt) })}
        </Banner>
      )}
      {refused === 0 ? null : (
        <Banner tone="warning" icon={ShieldAlert}>
          {t("sync.refused", { count: refused })}
        </Banner>
      )}
    </>
  )
}

/**
 * The sync queries GitHub gave fewer of than it holds: said, with the way to the settings, never a
 * silent cut.
 */
export const SyncCutBanner = ({
  cut,
  settingsHref,
}: {
  readonly cut: ReadonlyArray<SyncCut>
  readonly settingsHref: string
}) => {
  const t = useT(GitHubMessages)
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
