import { type DataSourceStatus, isTextKey, limitedTextOf, pageField } from "@daive/sdk/contracts"
import { TextView, useFormatters, useT } from "@daive/sdk/i18n/react"
import {
  AsyncContent,
  Banner,
  Button,
  EmptyState,
  GroupLabel,
  List,
  ListSkeleton,
  Page,
  PageHeader,
  SyncStatus,
  useNow,
} from "@daive/sdk/ui"
import { hrefOf, loadableOf, usePageContext } from "@daive/sdk/web"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { Settings } from "lucide-react"
import type { ReactNode } from "react"
import { LinearMessages } from "../../messages.ts"
import {
  type IssueItem,
  type LinearState,
  PLUGIN_ID,
  STATE_TYPES,
  type StateType,
  SYNCED_KEY,
} from "../../shared/index.ts"
import { IssueRow } from "../components/IssueRow.tsx"
import { STATE_LOOKS } from "../components/looks.tsx"
import { issuesAtom, linearAtom, refreshAtom, syncAtom } from "../data/linear.ts"

/** Where the plugin's settings are: the key, the teams, the pace. */
const SETTINGS_HREF = hrefOf(`/settings/plugins/${PLUGIN_ID}`)

/** The list's view until the views of 12.p2: every issue the copy holds. */
const VIEW = "all"

/** A group of the list: a state, by its type and its name (both teams' `In Progress` are one). */
const groupOf = (item: IssueItem) => `${item.issue.state.type}:${item.issue.state.name}`

const typeOfGroup = (group: string): StateType => {
  const type = group.slice(0, group.indexOf(":"))
  return STATE_TYPES.find((one) => one === type) ?? "backlog"
}

/** Whether the copy's read failed because Linear refused the key. */
const isRefused = (status: DataSourceStatus | undefined) =>
  status?.state === "failing" &&
  status.message !== null &&
  isTextKey(status.message) &&
  status.message.key === "core.connections.read.refused"

/** Whether it failed because Linear could not be reached. */
const isOffline = (status: DataSourceStatus | undefined) =>
  status?.state === "failing" &&
  status.message !== null &&
  isTextKey(status.message) &&
  status.message.key === "core.connections.read.unreachable"

const OpenSettings = () => {
  const t = useT(LinearMessages)
  return (
    <Button variant="secondary" icon={Settings} href={SETTINGS_HREF}>
      {t("action.openSettings")}
    </Button>
  )
}

/** What the page says above the list: a limit, Linear out of reach, a key refused, a first copy. */
const Notices = ({
  ready,
  status,
}: {
  readonly ready: Extract<LinearState, { _tag: "Ready" }>
  readonly status: DataSourceStatus | undefined
}): ReactNode => {
  const t = useT(LinearMessages)
  const formatters = useFormatters()
  const now = useNow()
  if (ready.pausedUntil !== null && ready.pausedUntil > now) {
    return (
      <Banner tone="waiting">{t("state.limited", { at: ready.pausedUntil })}</Banner>
    )
  }
  if (isRefused(status)) {
    return (
      <Banner tone="danger" actions={<OpenSettings />}>
        {t("state.refused")}
      </Banner>
    )
  }
  if (isOffline(status)) {
    return (
      <Banner tone="waiting">
        {status?.readAt === null || status?.readAt === undefined
          ? t("state.offlineNever")
          : t("state.offline", { at: status.readAt })}
      </Banner>
    )
  }
  if (ready.sync.phase !== "live") {
    return (
      <Banner tone="info">
        {t("state.reading", {
          teams: formatters.list(ready.sync.teams),
          count: ready.sync.copied,
        })}
      </Banner>
    )
  }
  return ready.sync.cut ? <Banner tone="info">{t("state.cut")}</Banner> : null
}

/** The sync line of the header: when it last read, or why it does not, and a button to read now. */
const Sync = ({ status }: { readonly status: DataSourceStatus }) => {
  const formatters = useFormatters()
  const now = useNow()
  const refresh = useAtomSet(refreshAtom)
  const said =
    status.state === "limited"
      ? limitedTextOf(status.nextAt, now, formatters)
      : status.state === "failing"
        ? LinearMessages.text("sync.failing")
        : status.state === "reading"
          ? LinearMessages.text("sync.reading")
          : status.readAt === null
            ? LinearMessages.text("sync.never")
            : LinearMessages.text("sync.at", { when: formatters.relativeTime(status.readAt, now) })
  return (
    <SyncStatus
      tone={
        status.state === "reading"
          ? "working"
          : status.state === "ok" || status.state === "idle"
            ? "neutral"
            : "waiting"
      }
      label={<TextView text={said} />}
      detail={status.message === null ? undefined : <TextView text={status.message} />}
      onRefresh={() => refresh({ payload: { id: status.id } })}
    />
  )
}

/**
 * `Issues`: the issues the copy holds, grouped by their state in Linear for now (the grouping by
 * what happens here comes with 12.p6), each with its priority, key, labels and state.
 */
export const IssuesPage = (): ReactNode => {
  const t = useT(LinearMessages)
  usePageContext({ owner: PLUGIN_ID, kind: "page", fields: { page: pageField.technical("issues") } })
  const linear = useAtomValue(linearAtom)
  const issues = useAtomValue(issuesAtom(VIEW))
  const status = useAtomValue(syncAtom).find((one) => one.key === SYNCED_KEY)
  const ready = AsyncResult.isSuccess(linear) && linear.value._tag === "Ready" ? linear.value : null
  const header = (
    <PageHeader
      title={t("list.title")}
      documentTitle={t("list.title")}
      actions={status === undefined ? undefined : <Sync status={status} />}
    />
  )
  if (AsyncResult.isSuccess(linear) && linear.value._tag === "NotConfigured") {
    return (
      <Page header={header}>
        <EmptyState
          size="hero"
          title={t("connect.title")}
          description={t("connect.description")}
          primary={<OpenSettings />}
        />
      </Page>
    )
  }
  // Never read yet: the skeleton, until my issues come.
  const firstRead = status === undefined || status.readAt === null
  return (
    <Page header={header}>
      {ready === null ? null : <Notices ready={ready} status={status} />}
      <AsyncContent
        state={loadableOf(issues)}
        skeleton={<ListSkeleton />}
        isEmpty={(page) => page.total === 0}
        empty={firstRead && !isRefused(status) ? <ListSkeleton /> : <EmptyState title={t("list.empty")} />}
        errorTitle={t("list.unreadable")}
      >
        {(page) => (
          <>
            <List
              aria-label={t("list.title")}
              items={page.items}
              getKey={(item) => item.issue.id}
              grouped={groupOf}
              groupLabel={(group, count, id) => (
                <GroupLabel id={id} count={count} icon={STATE_LOOKS[typeOfGroup(group)].icon}>
                  {group.slice(group.indexOf(":") + 1)}
                </GroupLabel>
              )}
              renderRow={(item) => <IssueRow item={item} />}
            />
            {page.total > page.items.length ? (
              <p className="px-3 py-2 text-secondary text-sm">
                {t("list.more", { shown: page.items.length, total: page.total })}
              </p>
            ) : null}
          </>
        )}
      </AsyncContent>
    </Page>
  )
}
