import { CORE_SOURCE, type Notification } from "@daive/sdk/contracts"
import { TextView, useT } from "@daive/sdk/i18n/react"
import { IconButton, RelativeTime } from "@daive/sdk/ui"
import { decodeSegment, hrefOf, PluginBoundary, useSlots } from "@daive/sdk/web"
import { useAtomSet, useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { CircleCheck, CircleX, Hand, Info, type LucideIcon, X } from "lucide-react"
import { NoticeRunStatus } from "../../runs/index.ts"
import { SessionStatus, sessionsAtom } from "../../sessions/index.ts"
import { dismissNotificationsAtom, markNotificationsReadAtom } from "../data/notifications.ts"
import { useWorded } from "../data/useNotifications.ts"
import { NotificationsWebMessages } from "../messages.ts"
import { sessionOfHref } from "../model/notices.ts"

/** A level as an icon, its tone and its word: never told by the color alone. */
const LEVELS: Readonly<
  Record<
    Notification["level"],
    {
      readonly icon: LucideIcon
      readonly color: string
      readonly label: "levelInfo" | "levelSuccess" | "levelAttention" | "levelError"
    }
  >
> = {
  info: { icon: Info, color: "text-tertiary", label: "levelInfo" },
  success: { icon: CircleCheck, color: "text-success-dot", label: "levelSuccess" },
  attention: { icon: Hand, color: "text-waiting-dot", label: "levelAttention" },
  error: { icon: CircleX, color: "text-danger-dot", label: "levelError" },
}

/**
 * The icon of a notice: for one of the core's about a session, the session's status as it is now
 * (a session that waited and no longer does says so); for one about a run, the run's; otherwise
 * its level. The level's word is always there for a screen reader.
 */
const NoticeIcon = ({ notification }: { readonly notification: Notification }) => {
  const t = useT(NotificationsWebMessages)
  const sessions = useAtomValue(sessionsAtom)
  const level = LEVELS[notification.level]
  const segment = notification.source === CORE_SOURCE ? sessionOfHref(notification.href) : null
  const id = segment === null ? null : decodeSegment(segment)
  const session =
    id !== null && AsyncResult.isSuccess(sessions)
      ? sessions.value.find((one) => one.id === id)
      : undefined
  // A session that ended well says it with the level's check, not a grey circle.
  const byLevel = <level.icon aria-hidden className={`size-4 ${level.color}`} />
  const icon =
    session !== undefined && (session.status !== "idle" || session.pending.length > 0) ? (
      <SessionStatus session={session} iconOnly />
    ) : notification.source === CORE_SOURCE && segment === null ? (
      <NoticeRunStatus href={notification.href} fallback={byLevel} />
    ) : (
      byLevel
    )
  return (
    <span className="flex h-5 shrink-0 items-center">
      {icon}
      <span className="sr-only">{t(level.label)}</span>
    </span>
  )
}

export interface NoticeCardProps {
  readonly notification: Notification
  /** `button`: its title opens it (a toast); `link`: the card is a link (the bell, the page). */
  readonly opens?: "link" | "button" | undefined
  /** Called when it leads elsewhere: the bell closes, the toast leaves. */
  readonly onOpen?: (() => void) | undefined
  /** × on hover: forgets it (the bell, the page); none in a toast, whose frame closes it. */
  readonly removable?: boolean | undefined
  /** Unread on a wash (the bell, the page); a toast stays plain. */
  readonly tinted?: boolean | undefined
}

/**
 * One notification, shared by the bell, the toasts and the page: the icon of what it is about,
 * its title and body, an unread dot before its time and its source; a click opens where it leads
 * and reads it. A plugin may draw the body of its own kinds (`notificationCards`).
 */
export const NoticeCard = ({
  notification,
  opens = "link",
  onOpen,
  removable = true,
  tinted = true,
}: NoticeCardProps) => {
  const t = useT(NotificationsWebMessages)
  const { plugins, notificationCards } = useSlots()
  const markRead = useAtomSet(markNotificationsReadAtom)
  const dismiss = useAtomSet(dismissNotificationsAtom)
  const worded = useWorded()
  // Its words are not here yet (a plugin's catalogs still loading): nothing, rather than keys.
  if (!worded(notification)) return null
  // A plugin may show its own notifications its own way, by their kind.
  const custom =
    notification.source === CORE_SOURCE
      ? undefined
      : notificationCards.get(`${notification.source}/${notification.kind}`)
  const source =
    notification.source === CORE_SOURCE
      ? t("core")
      : (plugins.find(({ id }) => id === notification.source)?.name ?? notification.source)
  const unread = notification.readAt === null
  const read = () => {
    if (unread) markRead({ payload: { ids: [notification.id] } })
    onOpen?.()
  }
  const title = (
    <span className="font-medium">
      <TextView text={notification.title} />
    </span>
  )
  // The title and its body make one sentence: the name in medium, the link on the name alone.
  const predicate =
    custom !== undefined || notification.body === null ? null : (
      <span className="text-secondary">
        {" "}
        <TextView text={notification.body} />
      </span>
    )
  const body =
    custom === undefined ? null : (
      <PluginBoundary plugin={custom.plugin}>
        <custom.value notification={notification} />
      </PluginBoundary>
    )
  const stretched =
    "rounded-sm text-left outline-hidden after:absolute after:inset-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
  return (
    <div
      className={`group/notice relative flex items-start gap-3 px-3.5 py-3 transition-colors hover:bg-hover/60 ${
        unread && tinted ? "bg-selected/50" : ""
      }`}
    >
      <NoticeIcon notification={notification} />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <p className="text-body text-primary">
          {notification.href === null ? (
            title
          ) : opens === "button" ? (
            <button
              type="button"
              onClick={() => {
                read()
                window.location.assign(hrefOf(notification.href ?? "/"))
              }}
              className={stretched}
            >
              {title}
            </button>
          ) : (
            <a href={hrefOf(notification.href)} onClick={read} className={stretched}>
              {title}
            </a>
          )}
          {predicate}
        </p>
        {body}
        <span className="mt-0.5 flex items-center gap-1.5 text-caption text-tertiary">
          {unread ? (
            <>
              <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-danger-dot" />
              <span className="sr-only">{t("unread")}</span>
            </>
          ) : null}
          <RelativeTime at={notification.at} />
          <span aria-hidden>·</span>
          <span className="truncate">{source}</span>
        </span>
      </div>
      {removable ? (
        <span className="relative z-10 flex shrink-0 items-center">
          <IconButton
            icon={X}
            size="sm"
            label={t("remove")}
            className="opacity-0 transition-opacity group-focus-within/notice:opacity-100 group-hover/notice:opacity-100 focus-visible:opacity-100"
            onClick={() => dismiss({ payload: { ids: [notification.id] } })}
          />
        </span>
      ) : null}
    </div>
  )
}
