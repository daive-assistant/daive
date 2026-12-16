import { CORE_SOURCE, pageField } from "@daive/sdk/contracts"
import { useT } from "@daive/sdk/i18n/react"
import {
  AsyncContent,
  Button,
  ConfirmDialog,
  EmptyState,
  FilterMenu,
  IconButton,
  ListSkeleton,
  Page,
  PageHeader,
  SegmentedControl,
} from "@daive/sdk/ui"
import {
  hrefOf,
  loadableOf,
  navigate,
  routeOf,
  usePageContext,
  usePath,
  useQuery,
  useSlots,
} from "@daive/sdk/web"
import { useAtomSet } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { Bell, CheckCheck, Filter, Settings, Trash2 } from "lucide-react"
import { NotificationList } from "../components/NotificationList.tsx"
import { dismissNotificationsAtom, markNotificationsReadAtom } from "../data/notifications.ts"
import { useNotifications } from "../data/useNotifications.ts"
import { NotificationsWebMessages } from "../messages.ts"
import { filterNotifications, type ReadFilter } from "../model/notices.ts"

const SETTINGS = hrefOf("/settings/notifications")

/**
 * `#/notifications`: every notification kept, by day, the latest first; unread only or all
 * (`?filter=`), from one source (`?plugin=`); "Clear all" asks first (`?clear=1` opens the
 * question).
 */
const NotificationsPage = () => {
  usePageContext({
    owner: "core",
    kind: "page",
    fields: { page: pageField.technical("notifications") },
  })
  const t = useT(NotificationsWebMessages)
  const path = usePath()
  const query = useQuery()
  const { plugins } = useSlots()
  const notifications = useNotifications()
  const markRead = useAtomSet(markNotificationsReadAtom)
  const dismiss = useAtomSet(dismissNotificationsAtom, { mode: "promiseExit" })
  const filter: ReadFilter = query.get("filter") === "unread" ? "unread" : "all"
  const source = query.get("plugin")
  const clearing = query.get("clear") === "1"
  const all = AsyncResult.isSuccess(notifications) ? notifications.value : []
  const unreadCount = all.filter((notification) => notification.readAt === null).length
  const shownCount = filterNotifications(all, filter, source).length

  /** The same page with `changes` in its query. */
  const withQuery = (changes: Readonly<Record<string, string | null>>) => {
    const next = new URLSearchParams(query)
    for (const [key, value] of Object.entries(changes)) {
      if (value === null) next.delete(key)
      else next.set(key, value)
    }
    const search = next.toString()
    navigate(`${routeOf(path)}${search === "" ? "" : `?${search}`}`, { replace: true })
  }

  const sources = [...new Set(all.map((notification) => notification.source))]
  const sourceName = (id: string) =>
    id === CORE_SOURCE ? t("core") : (plugins.find((plugin) => plugin.id === id)?.name ?? id)

  return (
    <Page
      header={
        <PageHeader
          title={t("title")}
          documentTitle={t("title")}
          description={t("description")}
          sticky={false}
          actions={
            // One visible action, the everyday one; the settings and "Clear all" are icons.
            all.length === 0 ? null : (
              <>
                <IconButton
                  icon={Settings}
                  variant="secondary"
                  label={t("settings")}
                  href={SETTINGS}
                />
                <IconButton
                  icon={Trash2}
                  variant="secondary"
                  label={t("clearAll")}
                  onClick={() => withQuery({ clear: "1" })}
                />
                <Button
                  variant="secondary"
                  icon={CheckCheck}
                  disabled={unreadCount === 0}
                  onClick={() => markRead({ payload: {} })}
                >
                  {t("markAllRead")}
                </Button>
              </>
            )
          }
          toolbar={
            all.length === 0 ? undefined : (
              <div className="flex w-full flex-wrap items-center gap-2">
                <SegmentedControl
                  aria-label={t("filterRead")}
                  size="sm"
                  value={filter}
                  onChange={(next) => withQuery({ filter: next === "unread" ? "unread" : null })}
                  options={[
                    { value: "all", label: t("filterAll"), count: all.length },
                    { value: "unread", label: t("filterUnread"), count: unreadCount },
                  ]}
                />
                {sources.length > 1 ? (
                  <FilterMenu
                    label={t("filterSource")}
                    icon={Filter}
                    mode="multiple"
                    options={sources.map((id) => ({
                      value: id,
                      label: sourceName(id),
                      count: all.filter((notification) => notification.source === id).length,
                    }))}
                    value={source === null ? [] : [source]}
                    // One source at a time (`?plugin=`): the last one checked.
                    onChange={(next) =>
                      withQuery({ plugin: next.filter((id) => id !== source).at(0) ?? null })
                    }
                  />
                ) : null}
                <span className="ml-auto text-small text-tertiary tabular-nums">
                  {t("count", { count: shownCount })}
                </span>
              </div>
            )
          }
        />
      }
    >
      <AsyncContent
        state={loadableOf(notifications)}
        skeleton={<ListSkeleton rows={5} />}
        errorTitle={t("readFailed")}
        isEmpty={(list) => list.length === 0}
        empty={
          <EmptyState
            icon={Bell}
            size="hero"
            title={t("emptyTitle")}
            description={t("emptyDescription")}
            primary={
              <Button variant="primary" icon={Settings} href={SETTINGS}>
                {t("settings")}
              </Button>
            }
          />
        }
      >
        {(list) => {
          const shown = filterNotifications(list, filter, source)
          return shown.length === 0 ? (
            <EmptyState
              icon={CheckCheck}
              size="section"
              title={t("emptyUnreadTitle")}
              description={t("emptyUnreadDescription")}
              primary={
                <Button variant="primary" onClick={() => withQuery({ filter: null, plugin: null })}>
                  {t("seeAll")}
                </Button>
              }
            />
          ) : (
            <section aria-label={t("list")}>
              <NotificationList notifications={shown} framed />
            </section>
          )
        }}
      </AsyncContent>
      <ConfirmDialog
        open={clearing && all.length > 0}
        onOpenChange={(open) => {
          if (!open) withQuery({ clear: null })
        }}
        tone="danger"
        title={t("clearCountTitle", { count: all.length })}
        body={t("clearAllDescription")}
        confirmLabel={t("clearAllConfirm")}
        onConfirm={async () => {
          await dismiss({ payload: {} })
        }}
      />
    </Page>
  )
}

export default NotificationsPage
