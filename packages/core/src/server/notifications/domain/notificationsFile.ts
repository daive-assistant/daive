import { Notification } from "@daive/sdk/contracts"
import { Schema } from "effect"

export const NOTIFICATIONS_FILE_NAME = "notifications.json"
export const NOTIFICATIONS_FILE_VERSION = 1

/** `notifications.json` v1: what the person was told, the latest first. */
export const NotificationsFile = Schema.Struct({
  version: Schema.Literal(NOTIFICATIONS_FILE_VERSION),
  notifications: Schema.Array(Notification),
})
export type NotificationsFile = typeof NotificationsFile.Type

/** How `notifications.json` is opened through `Home.file`. */
export const NOTIFICATIONS_FILE_SPEC = {
  schema: NotificationsFile,
  version: NOTIFICATIONS_FILE_VERSION,
  empty: { version: NOTIFICATIONS_FILE_VERSION, notifications: [] },
} as const
