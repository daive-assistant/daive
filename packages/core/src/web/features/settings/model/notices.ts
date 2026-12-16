import {
  CORE_SOURCE,
  isNoticeOn,
  type NoticeKindInfo,
  noticeKey,
  type Preferences,
} from "@daive/sdk/contracts"

/** The core's kinds split by what they are about: `session.*`, then any other. */
export type CorePart = "sessions" | "other"

/** The kinds of one group, as Settings › Notifications shows them: one card each. */
export interface NoticeGroup {
  /** `core:sessions`, `core:other` or the plugin's id. */
  readonly key: string
  readonly source: string
  /** The plugin's name; `null` for the core's. */
  readonly name: string | null
  /** For the core's: which of its parts. */
  readonly part: CorePart | null
  readonly kinds: ReadonlyArray<NoticeKindInfo>
}

const partOf = (kind: string): CorePart => (kind.startsWith("session.") ? "sessions" : "other")

const PARTS: ReadonlyArray<CorePart> = ["sessions", "other"]

/**
 * The kinds declared, in groups: the core's first, split by their prefix ("Sessions", then any
 * other), then each plugin's in the order of their names, the kinds of each in the order declared.
 * An empty group is left out.
 */
export const noticeGroups = (
  kinds: ReadonlyArray<NoticeKindInfo>,
  names: ReadonlyMap<string, string>,
): ReadonlyArray<NoticeGroup> => {
  const sources: Array<string> = []
  for (const kind of kinds) if (!sources.includes(kind.source)) sources.push(kind.source)
  const nameOf = (source: string) => names.get(source) ?? source
  const core = kinds.filter((kind) => kind.source === CORE_SOURCE)
  const coreGroups = PARTS.map((part) => ({
    key: `${CORE_SOURCE}:${part}`,
    source: CORE_SOURCE,
    name: null,
    part,
    kinds: core.filter((kind) => partOf(kind.kind) === part),
  })).filter((group) => group.kinds.length > 0)
  const pluginGroups = sources
    .filter((source) => source !== CORE_SOURCE)
    .toSorted((a, b) => nameOf(a).localeCompare(nameOf(b)))
    .map((source) => ({
      key: source,
      source,
      name: nameOf(source),
      part: null,
      kinds: kinds.filter((kind) => kind.source === source),
    }))
  return [...coreGroups, ...pluginGroups]
}

type Chosen = Pick<Preferences["notifications"], "muted" | "unmuted">
type KindRef = Pick<NoticeKindInfo, "source" | "kind" | "defaultOn">

/**
 * Whether I receive this kind: a kind I never touched is on, unless it says it is off by default
 * (`defaultOn: false`).
 */
export const isOn = (chosen: Chosen, kind: KindRef): boolean => isNoticeOn(chosen, kind)

/**
 * `muted` and `unmuted` once this kind is turned on or off: a kind on by default is muted, one off
 * by default is unmuted; a key never twice, the others kept as they are.
 */
export const chosenWith = (chosen: Chosen, kind: KindRef, on: boolean): Chosen => {
  const key = noticeKey(kind.source, kind.kind)
  const muted = chosen.muted.filter((one) => one !== key)
  const unmuted = chosen.unmuted.filter((one) => one !== key)
  return kind.defaultOn === false
    ? { muted, unmuted: on ? [...unmuted, key] : unmuted }
    : { muted: on ? muted : [...muted, key], unmuted }
}

/** The `SetPreferences` patch for the notifications: the whole of it, the server replaces keys. */
export const notificationsPatch = (
  current: Preferences["notifications"],
  change: Partial<Preferences["notifications"]>,
): {
  readonly notifications: {
    readonly browser: boolean
    readonly muted: Array<string>
    readonly unmuted: Array<string>
  }
} => {
  const next = { ...current, ...change }
  return {
    notifications: { browser: next.browser, muted: [...next.muted], unmuted: [...next.unmuted] },
  }
}

/**
 * What this browser lets Daive do with its notifications: none at all, none on a page that is not
 * secure (served neither from localhost nor HTTPS), not yet asked, allowed, refused.
 */
export type BrowserSupport = "unsupported" | "insecure" | "ask" | "granted" | "denied"

export const browserSupportOf = (
  permission: NotificationPermission | null,
  secure = true,
): BrowserSupport =>
  permission === null
    ? secure
      ? "unsupported"
      : "insecure"
    : permission === "default"
      ? "ask"
      : permission
