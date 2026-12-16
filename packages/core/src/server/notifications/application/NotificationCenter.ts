import {
  isNoticeOn,
  type NewNotification,
  Notification,
  NotificationsMessages,
  Refused,
} from "@daive/sdk/contracts"
import { Clock, Context, Effect, Layer, type Stream, SubscriptionRef } from "effect"
import { Home, Redactor } from "../../platform/index.ts"
import { Preferences } from "../../settings/index.ts"
import { NOTIFICATIONS_FILE_NAME, NOTIFICATIONS_FILE_SPEC } from "../domain/notificationsFile.ts"
import {
  type Condition,
  isAbout,
  scrubbedNotification,
  withConditionEnded,
  withNotification,
} from "../domain/rules.ts"
import { NoticeKinds } from "./NoticeKinds.ts"

/**
 * What Daive tells the person, the core's notifications and the plugins' alike: decided on the
 * server, so that every page, and a later one, shows the same; kept across restarts in
 * `notifications.json`. Titles and bodies are `Text`, naming things by reference only, and every
 * text a notification carries is scrubbed of the secrets the `Redactor` knows before it is kept.
 */
export class NotificationCenter extends Context.Service<
  NotificationCenter,
  {
    /**
     * Tells the person `notification` in the name of `owner`: `core`, or a plugin's id. A kind
     * `owner` did not declare is refused (a bug of the owner, logged). One of a kind the person
     * turned off (`Preferences.notifications`) is given back as it would have been, and neither
     * kept nor shown.
     */
    readonly notify: (
      owner: string,
      notification: NewNotification,
    ) => Effect.Effect<Notification, Refused>
    /** The notifications kept, the latest first, at once and then on every change. */
    readonly changes: Stream.Stream<ReadonlyArray<Notification>>
    /**
     * Marks `ids` as read, every one without `ids`; with `about`, only those about that page of
     * the app (read on view, `isAbout`).
     */
    readonly markRead: (ids?: ReadonlyArray<string>, about?: string) => Effect.Effect<void>
    /**
     * The thing `key` of `source` no longer needs me (a session answered): its notifications sent
     * until now are read (unread ends with its condition).
     */
    readonly conditionEnded: (condition: Condition) => Effect.Effect<void>
    /** Forgets `ids`, every one without `ids`. */
    readonly dismiss: (ids?: ReadonlyArray<string>) => Effect.Effect<void>
  }
>()("@daive/core/server/notifications/NotificationCenter") {
  static readonly layer = Layer.effect(
    NotificationCenter,
    Effect.gen(function* () {
      const home = yield* Home
      const kinds = yield* NoticeKinds
      const preferences = yield* Preferences
      const redactor = yield* Redactor
      const file = yield* home.file(NOTIFICATIONS_FILE_NAME, NOTIFICATIONS_FILE_SPEC)
      const kept = yield* SubscriptionRef.make((yield* file.read).notifications)

      /**
       * Changes the notifications with `f`, in the file and in memory under one lock (the
       * notifications' own): the file is written from what it holds, and two changes never write
       * the older one last.
       */
      const change = (f: (before: ReadonlyArray<Notification>) => ReadonlyArray<Notification>) =>
        SubscriptionRef.updateEffect(kept, () =>
          Effect.map(
            file.update((content) => ({ ...content, notifications: f(content.notifications) })),
            (written) => written.notifications,
          ),
        )

      const among = (ids: ReadonlyArray<string> | undefined) => (notification: Notification) =>
        ids === undefined || ids.includes(notification.id)

      const notify = Effect.fn("notifications.NotificationCenter.notify")(function* (
        owner: string,
        added: NewNotification,
      ) {
        const declared = yield* kinds.find(owner, added.kind)
        if (declared === null) {
          yield* Effect.logWarning(
            `${owner} sent a notification of the undeclared kind "${added.kind}": declare it in its notices.`,
          )
          return yield* new Refused({
            message: NotificationsMessages.text("undeclaredKind", {
              source: owner,
              kind: added.kind,
            }),
          })
        }
        const notification = new Notification({
          id: crypto.randomUUID(),
          at: yield* Clock.currentTimeMillis,
          source: owner,
          kind: added.kind,
          level: added.level ?? declared.level,
          ...scrubbedNotification(added, yield* redactor.scrubber),
          ...(added.entity === undefined ? {} : { entity: added.entity }),
          readAt: null,
        })
        if (isNoticeOn((yield* preferences.get).notifications, declared)) {
          yield* change((before) => withNotification(before, notification))
        }
        return notification
      })

      const markRead = Effect.fn("notifications.NotificationCenter.markRead")(function* (
        ids?: ReadonlyArray<string>,
        about?: string,
      ) {
        const now = yield* Clock.currentTimeMillis
        yield* change((before) =>
          before.map((notification) =>
            notification.readAt === null &&
            among(ids)(notification) &&
            (about === undefined || isAbout(notification, about))
              ? new Notification({ ...notification, readAt: now })
              : notification,
          ),
        )
      })

      const conditionEnded = Effect.fn("notifications.NotificationCenter.conditionEnded")(
        function* (condition: Condition) {
          const now = yield* Clock.currentTimeMillis
          const before = yield* SubscriptionRef.get(kept)
          // Most conditions end with nothing unread about them: no write then.
          if (withConditionEnded(before, condition, now).every((one, i) => one === before[i])) {
            return
          }
          yield* change((held) => withConditionEnded(held, condition, now))
        },
      )

      const dismiss = Effect.fn("notifications.NotificationCenter.dismiss")(function* (
        ids?: ReadonlyArray<string>,
      ) {
        yield* change((before) => before.filter((one) => !among(ids)(one)))
      })

      return NotificationCenter.of({
        notify,
        changes: SubscriptionRef.changes(kept),
        markRead,
        conditionEnded,
        dismiss,
      })
    }),
  )
}
