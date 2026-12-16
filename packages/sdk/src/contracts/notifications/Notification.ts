import { Schema } from "effect"
import { EntityRef } from "../store/Entity.ts"
import { Text } from "../values/Text.ts"

/**
 * - `info`: something happened.
 * - `success`: something ended well.
 * - `attention`: something waits for the person.
 * - `error`: something failed.
 */
export const NotificationLevel = Schema.Literals(["info", "success", "attention", "error"])
export type NotificationLevel = typeof NotificationLevel.Type

/** The source of the notifications of the core itself; a plugin's are its id. */
export const CORE_SOURCE = "core"

/**
 * What a plugin, or the core, tells the person. It is written to disk and may show on a locked
 * screen: `title` and `body` name things by reference (a session's name, `team/api!42`), not by
 * what someone else wrote in them.
 */
export class NewNotification extends Schema.Class<NewNotification>("NewNotification")({
  /** What it is among its source's notifications, e.g. `session.waiting`: declared in its source's notice kinds, and preferences mute by it. */
  kind: Schema.String,
  title: Text,
  body: Schema.optionalKey(Text),
  /** Default: the level its kind declares (`NoticeKind.level`). */
  level: Schema.optionalKey(NotificationLevel),
  /** Where a click leads, a route of the app, e.g. `/sessions/<id>`. */
  href: Schema.optionalKey(Schema.String),
  /**
   * Replaces the notification of the same source with the same key, e.g. one per session: the
   * latest state of a thing, not its history.
   */
  key: Schema.optionalKey(Schema.String),
  /** What it is about, e.g. the merge request of a pipeline that failed. */
  entity: Schema.optionalKey(EntityRef),
  /** Anything the source's own card wants back. */
  data: Schema.optionalKey(Schema.Unknown),
}) {}

export class Notification extends Schema.Class<Notification>("Notification")({
  id: Schema.String,
  /** Epoch milliseconds. */
  at: Schema.Number,
  /** `core`, or the id of the plugin that sent it. */
  source: Schema.String,
  kind: Schema.String,
  title: Text,
  body: Schema.NullOr(Text),
  level: NotificationLevel,
  href: Schema.NullOr(Schema.String),
  key: Schema.NullOr(Schema.String),
  /** What it is about (`NewNotification.entity`). */
  entity: Schema.optionalKey(EntityRef),
  data: Schema.optionalKey(Schema.Unknown),
  /** When it was read, `null` until then. */
  readAt: Schema.NullOr(Schema.Number),
}) {}

/** How many notifications are kept: the oldest leave first. */
export const NOTIFICATIONS_KEPT = 300

/** A kind of notification a source sends: declared once, listed in Settings › Notifications. */
export const NoticeKind = Schema.Struct({
  /** Unique in its source, e.g. `pipelineFailed`. */
  kind: Schema.String,
  label: Text,
  /** One line in Settings › Notifications. */
  help: Text,
  level: NotificationLevel,
  /**
   * Default `true`. `false`: off until I turn it on in Settings › Notifications
   * (`Preferences.notifications.unmuted`).
   */
  defaultOn: Schema.optionalKey(Schema.Boolean),
})
export type NoticeKind = typeof NoticeKind.Type

/** As Settings › Notifications lists them, grouped by source. */
export const NoticeKindInfo = Schema.Struct({ source: Schema.String, ...NoticeKind.fields })
export type NoticeKindInfo = typeof NoticeKindInfo.Type

/** `<source>/<kind>`: the key of a notice kind in `Preferences.notifications.muted`. */
export const noticeKey = (source: string, kind: string): string => `${source}/${kind}`

/**
 * Whether I receive a kind: one on by default unless I muted it, one off by default
 * (`defaultOn: false`) only once I turned it on.
 */
export const isNoticeOn = (
  chosen: { readonly muted: ReadonlyArray<string>; readonly unmuted: ReadonlyArray<string> },
  kind: { readonly source: string; readonly kind: string; readonly defaultOn?: boolean },
): boolean => {
  const key = noticeKey(kind.source, kind.kind)
  return kind.defaultOn === false ? chosen.unmuted.includes(key) : !chosen.muted.includes(key)
}
