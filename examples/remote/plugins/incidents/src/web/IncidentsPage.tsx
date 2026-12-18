import { limitedTextOf } from "@daive/sdk/contracts"
import { TextView, useFormatters, useT } from "@daive/sdk/i18n/react"
import {
  AsyncContent,
  EmptyState,
  ErrorState,
  List,
  ListSkeleton,
  Page,
  PageHeader,
  Row,
  SyncStatus,
  useNow,
} from "@daive/sdk/ui"
import { DaiveClient, loadableOf, pluginClient, sourceStatusAtom, watchAtom } from "@daive/sdk/web"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { Atom } from "effect/reactivity"
import type { ReactNode } from "react"
import { IncidentsMessages as M } from "../messages.ts"
import { Incidents, OPEN_KEY } from "../shared/plugin.ts"

/** The open incidents, alive across pages: the sidebar's badge reads them too. */
const client = pluginClient(Incidents)
export const incidentsAtom = Atom.keepAlive(watchAtom(client, "WatchIncidents", undefined))
const statusAtom = sourceStatusAtom(Incidents, "open")
const refreshAtom = DaiveClient.mutation("RefreshDataSource")

export const IncidentsPage = (): ReactNode => {
  const t = useT(M)
  const formatters = useFormatters()
  const now = useNow()
  const refresh = useAtomSet(refreshAtom)
  const incidents = useAtomValue(incidentsAtom)
  // None while the plugin is not configured: no line, and an empty state that says so.
  const status = useAtomValue(statusAtom).find((one) => one.key === OPEN_KEY)
  const state = status?.state
  // Said in words, never by color alone: "Synced 2 min ago", "Rate limited · next read in 2 min".
  const said =
    status === undefined
      ? null
      : state === "limited"
        ? limitedTextOf(status.nextAt, now, formatters)
        : state === "failing"
          ? M.text("sync.failing")
          : state === "reading"
            ? M.text("sync.reading")
            : status.readAt === null
              ? M.text("sync.never")
              : M.text("sync.at", { when: formatters.relativeTime(status.readAt, now) })
  const sync = status !== undefined && said !== null && (
    <SyncStatus
      tone={
        state === "reading" ? "working" : state === "ok" || state === "idle" ? "neutral" : "waiting"
      }
      label={<TextView text={said} />}
      detail={status.message === null ? undefined : <TextView text={status.message} />}
      onRefresh={() => refresh({ payload: { id: status.id } })}
    />
  )
  // Never read, and the service refuses or limits: why, and when it reads next.
  const unread = status?.readAt === null && (state === "failing" || state === "limited")
  return (
    <Page header={<PageHeader title={t("title")} documentTitle={t("title")} actions={sync} />}>
      <AsyncContent
        state={loadableOf(incidents)}
        skeleton={<ListSkeleton />}
        isEmpty={(list) => list.length === 0}
        empty={
          status === undefined ? (
            <EmptyState title={t("notConnected")} description={t("notConnectedHelp")} />
          ) : unread && said !== null ? (
            <ErrorState
              title={t("unreadable")}
              message={<TextView text={state === "failing" ? (status.message ?? said) : said} />}
            />
          ) : (
            <EmptyState title={t("empty")} />
          )
        }
        errorTitle={t("unreadable")}
      >
        {(list) => (
          <List
            aria-label={t("title")}
            items={list.toSorted((a, b) => b.startedAt.localeCompare(a.startedAt))}
            getKey={(incident) => incident.id}
            renderRow={({ title, impact, startedAt }) => (
              <Row
                title={title}
                meta={[
                  t(`impact.${impact}`),
                  t("started", { when: formatters.relativeTime(Date.parse(startedAt), now) }),
                ]}
              />
            )}
          />
        )}
      </AsyncContent>
    </Page>
  )
}
