import { defineMessages, type Formatters } from "@daive/sdk/i18n"

/**
 * What the notifications say, namespace `web.notifications`: the bell, the page, the toasts, and
 * Settings › Notifications (its page is Settings', its words are these).
 */
export const NotificationsWebMessages = defineMessages("web.notifications", {
  en: {
    title: "Notifications",
    description: "What Daive and its plugins tell me: a wait, work done, a failure.",
    list: "My notifications",
    markAllRead: "Mark all as read",
    clearAll: "Clear all",
    clearAllDescription:
      "They leave the bell and this page. What they told stays where it happened.",
    clearAllConfirm: "Clear all",
    remove: "Remove this notification",
    emptyTitle: "No notifications.",
    emptyDescription: "What ends or changes arrives here, even what ended while Daive was closed.",
    emptyUnreadTitle: "All read.",
    emptyUnreadDescription: "Notifications already read stay under “All”.",
    seeAll: "See all",
    readFailed: "Notifications could not be read",
    unread: "Unread",
    levelInfo: "Information",
    levelSuccess: "Success",
    levelAttention: "Waiting for me",
    levelError: "Failure",
    bell: "Notifications",
    bellUnread: (p: { count: number }, f: Formatters) =>
      `Notifications, ${f.number(p.count)} unread`,
    seeAllNotifications: "See all notifications",
    settings: "Notification settings",
    today: "Today",
    yesterday: "Yesterday",
    earlier: "Earlier",
    filterUnread: "Unread",
    filterAll: "All",
    filterSource: "Source",
    filterRead: "Read or not",
    core: "Daive",
    chooseNotifications: "Choose the notifications I receive",
    clearCountTitle: (p: { count: number }, f: Formatters) =>
      p.count === 1 ? "Clear the notification?" : `Clear the ${f.number(p.count)} notifications?`,
    retry: "Retry",
    count: (p: { count: number }, f: Formatters) =>
      `${f.number(p.count)} ${f.plural(p.count, { one: "notification", other: "notifications" })}`,
    unreadCount: (p: { count: number }, f: Formatters) => `${f.number(p.count)} unread`,
    cmdMarkAllRead: "Mark all notifications as read",
    cmdOpen: "Open the notifications",

    // Settings › Notifications.
    tabIntro:
      "What ends or changes arrives under the bell and shows for a moment in the corner of the page; what happened while Daive was closed arrives when it opens again. A notification only says names and references (a session, team/api!42), never an excerpt of a conversation. New kinds are on by default.",
    browserGroup: "Browser",
    browserTitle: "Browser notifications",
    browserHelp: "Daive also tells me through the system when it is not in front of me.",
    browserNotAllowedYet:
      "The browser does not allow them for Daive yet: it will ask for my consent.",
    browserAllowedNote:
      "This browser allows them. If nothing shows, the system may block them for the browser.",
    browserInsecure:
      "The browser only allows them on a page served from localhost or HTTPS: open Daive through http://localhost.",
    browserUnsupported: "This browser cannot show notifications.",
    browserDenied: "This browser blocks them: allow them in the site settings, then come back.",
    browserAllow: "Allow in this browser",
    browserTest: "Test",
    browserSampleTitle: "Daive",
    browserSampleBody: "This is what a notification from Daive looks like.",
    groupSessions: "Sessions",
    coreKinds: "Daive",
    kindSwitch: (p: { group: string; kind: string }) => `${p.group}: ${p.kind}`,
    kindsReadFailed: "The kinds of notifications could not be read",
    noKinds: "No kind of notification yet.",
    preferenceFailed: "The setting was not saved.",
  },
})
