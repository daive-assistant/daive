/**
 * Notifications: the page (`routes.ts`), the bell the sidebar shows, what notifications do by
 * themselves (`NoticeEffects`: toasts, browser notices, read on view, mounted by the shell), what
 * the palette's commands use, and the words of Settings › Notifications.
 */
export { NoticeEffects } from "./components/NoticeEffects.tsx"
export { NotificationBell } from "./components/NotificationBell.tsx"
export {
  markNotificationsReadAtom,
  notificationsAtom,
  unreadCountAtom,
} from "./data/notifications.ts"
export { NotificationsWebMessages } from "./messages.ts"
