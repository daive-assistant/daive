import type { Notification } from "@daive/sdk/contracts"
import { useT } from "@daive/sdk/i18n/react"
import { GroupLabel, useNow } from "@daive/sdk/ui"
import { type ReactNode, useId } from "react"
import { NotificationsWebMessages } from "../messages.ts"
import { byDay, type DayGroup } from "../model/notices.ts"
import { NoticeCard } from "./NoticeCard.tsx"

const Day = ({
  day,
  framed,
  children,
}: {
  readonly day: DayGroup
  readonly framed: boolean
  readonly children: ReactNode
}) => {
  const t = useT(NotificationsWebMessages)
  const id = useId()
  return (
    <section aria-labelledby={id} className={framed ? "flex flex-col gap-2" : "flex flex-col"}>
      <GroupLabel id={id} className={framed ? "px-1" : "px-3.5 pt-3 pb-1"}>
        {t(day)}
      </GroupLabel>
      {children}
    </section>
  )
}

/**
 * Notifications by day, "Today", "Yesterday", "Earlier", the latest first, each a notice card.
 * `framed`: each day in a card of its own (the page); else one plain list (the bell).
 */
export const NotificationList = ({
  notifications,
  onOpen,
  framed = false,
}: {
  readonly notifications: ReadonlyArray<Notification>
  readonly onOpen?: (() => void) | undefined
  readonly framed?: boolean | undefined
}) => {
  const now = useNow()
  return (
    <div className={framed ? "flex flex-col gap-6" : "flex flex-col"}>
      {byDay(notifications, now).map(({ day, items }) => (
        <Day key={day} day={day} framed={framed}>
          <ul
            className={
              framed
                ? "flex flex-col divide-y divide-subtle overflow-hidden rounded-xl border border-default bg-raised shadow-xs"
                : "flex flex-col divide-y divide-subtle"
            }
          >
            {items.map((notification) => (
              <li key={notification.id}>
                <NoticeCard notification={notification} onOpen={onOpen} />
              </li>
            ))}
          </ul>
        </Day>
      ))}
    </div>
  )
}
