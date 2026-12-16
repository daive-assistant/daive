import { useT } from "@daive/sdk/i18n/react"
import { Button, ConfirmDialog, CountBadge, IconButton, Popover, Spinner } from "@daive/sdk/ui"
import { navigate } from "@daive/sdk/web"
import { useAtomRefresh, useAtomSet, useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { Bell, CheckCheck, Settings, Trash2 } from "lucide-react"
import { useState } from "react"
import {
  dismissNotificationsAtom,
  markNotificationsReadAtom,
  notificationsAtom,
  unreadCountAtom,
} from "../data/notifications.ts"
import { useNotifications } from "../data/useNotifications.ts"
import { NotificationsWebMessages } from "../messages.ts"
import { NotificationList } from "./NotificationList.tsx"

/** How many notifications the bell shows; the page shows them all. */
const SHOWN = 20

/**
 * The bell: the count of unread notifications, and a popover with the latest ones by day; "Mark
 * all as read", "Clear all" (asked first) and the settings as icon buttons; the way to the page
 * at its foot. `side`: where the popover opens, to the right from the sidebar's rail.
 */
export const NotificationBell = ({
  side = "bottom",
}: {
  readonly side?: "bottom" | "right" | undefined
}) => {
  const t = useT(NotificationsWebMessages)
  const [open, setOpen] = useState(false)
  const unread = useAtomValue(unreadCountAtom)
  const notifications = useNotifications()
  const markRead = useAtomSet(markNotificationsReadAtom)
  const dismiss = useAtomSet(dismissNotificationsAtom, { mode: "promiseExit" })
  const refresh = useAtomRefresh(notificationsAtom)
  const [clearing, setClearing] = useState(false)
  const close = () => setOpen(false)
  const go = (to: string) => () => {
    close()
    navigate(to)
  }
  const label = unread > 0 ? t("bellUnread", { count: unread }) : t("bell")
  const all = AsyncResult.isSuccess(notifications) ? notifications.value : []
  return (
    <>
      <Popover
        open={open}
        onOpenChange={setOpen}
        side={side}
        align="start"
        // The panel takes the focus, not its first icon button: no tooltip opens by itself.
        focusPanel
        aria-label={t("title")}
        className="flex w-96 max-w-[calc(100vw-24px)] flex-col p-0"
        trigger={
          <button
            type="button"
            aria-label={label}
            className="relative flex size-8 shrink-0 items-center justify-center rounded-lg text-secondary transition-colors outline-hidden hover:bg-default/60 hover:text-primary focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus data-[state=open]:bg-raised data-[state=open]:text-primary data-[state=open]:shadow-xs data-[state=open]:ring-1 data-[state=open]:ring-default dark:data-[state=open]:bg-hover"
          >
            <Bell aria-hidden className="size-4" />
            {unread > 0 ? (
              <CountBadge
                count={unread}
                tone="danger"
                label={t("unreadCount", { count: unread })}
                className="absolute -top-1 -right-1 ring-2 ring-canvas"
              />
            ) : null}
          </button>
        }
      >
        <header className="flex items-center gap-0.5 border-b border-default py-2 pr-2 pl-3.5">
          <h2 className="flex-1 text-heading font-semibold text-primary">{t("title")}</h2>
          {unread === 0 ? null : (
            <IconButton
              icon={CheckCheck}
              size="sm"
              label={t("markAllRead")}
              onClick={() => markRead({ payload: {} })}
            />
          )}
          {all.length === 0 ? null : (
            <IconButton
              icon={Trash2}
              size="sm"
              label={t("clearAll")}
              onClick={() => {
                close()
                setClearing(true)
              }}
            />
          )}
          <IconButton
            icon={Settings}
            size="sm"
            label={t("chooseNotifications")}
            onClick={go("/settings/notifications")}
          />
        </header>
        <div className="max-h-[min(520px,calc(100dvh-160px))] overflow-y-auto">
          {AsyncResult.isSuccess(notifications) ? (
            all.length === 0 ? (
              <div className="flex flex-col items-center gap-1 px-6 py-8 text-center">
                <Bell aria-hidden className="mb-1 size-5 text-disabled" />
                <p className="text-body font-medium text-primary">{t("emptyTitle")}</p>
                <p className="text-small text-secondary">{t("emptyDescription")}</p>
              </div>
            ) : (
              <NotificationList notifications={all.slice(0, SHOWN)} onOpen={close} />
            )
          ) : AsyncResult.isFailure(notifications) ? (
            <p className="px-3.5 py-6 text-center text-small text-danger">
              {t("readFailed")}{" "}
              <button
                type="button"
                onClick={refresh}
                className="font-medium underline underline-offset-2 hover:no-underline"
              >
                {t("retry")}
              </button>
            </p>
          ) : (
            <div className="flex justify-center py-8">
              <Spinner label={t("title")} />
            </div>
          )}
        </div>
        <footer className="border-t border-default p-1.5">
          <Button variant="ghost" size="sm" className="w-full" onClick={go("/notifications")}>
            {t("seeAllNotifications")}
          </Button>
        </footer>
      </Popover>
      <ConfirmDialog
        open={clearing && all.length > 0}
        onOpenChange={setClearing}
        tone="danger"
        title={t("clearCountTitle", { count: all.length })}
        body={t("clearAllDescription")}
        confirmLabel={t("clearAllConfirm")}
        onConfirm={async () => {
          await dismiss({ payload: {} })
        }}
      />
    </>
  )
}
