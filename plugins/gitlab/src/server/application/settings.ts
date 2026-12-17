import type { SettingsField } from "@daive/sdk/contracts"
import { PluginSettings } from "@daive/sdk/server"
import { Effect, Schema } from "effect"
import { GitLabMessages } from "../../messages.ts"
import { DEFAULT_SYNC_QUERIES, MERGE_REQUEST_FILTER } from "../../shared/filter.ts"
import { originOf } from "../../shared/reference.ts"
import type { Connection } from "../adapters/rest.ts"

/** The review label when the person names none. */
export const DEFAULT_READY_LABEL = "RFR"
/** Service accounts start with this, unless the person says otherwise. */
export const DEFAULT_SERVICE_ACCOUNTS: ReadonlyArray<string> = ["sa_"]
/** How often GitLab is read while a page of Daive is shown, in seconds. */
export const POLL_EVERY_SECONDS = { default: 60, min: 15, max: 3600 } as const

/** The fields of Settings › Plugins › GitLab. */
export const SETTINGS: ReadonlyArray<SettingsField> = [
  {
    type: "text",
    name: "url",
    label: GitLabMessages.text("settings.url"),
    help: GitLabMessages.text("settings.url.help"),
    format: "url",
    required: true,
    placeholder: "https://gitlab.example.com",
  },
  {
    type: "secret",
    name: "token",
    label: GitLabMessages.text("settings.token"),
    help: GitLabMessages.text("settings.token.help"),
    required: true,
  },
  {
    type: "number",
    name: "pollEverySeconds",
    label: GitLabMessages.text("settings.pollEverySeconds"),
    help: GitLabMessages.text("settings.pollEverySeconds.help"),
    default: POLL_EVERY_SECONDS.default,
    min: POLL_EVERY_SECONDS.min,
    max: POLL_EVERY_SECONDS.max,
    step: 1,
    unit: GitLabMessages.text("settings.pollEverySeconds.unit"),
  },
  {
    type: "list",
    name: "syncQueries",
    label: GitLabMessages.text("settings.syncQueries"),
    help: GitLabMessages.text("settings.syncQueries.help"),
    placeholder: "project:team/api AND label:backend",
    default: [...DEFAULT_SYNC_QUERIES],
    grammar: MERGE_REQUEST_FILTER,
  },
  {
    type: "text",
    name: "readyLabel",
    label: GitLabMessages.text("settings.readyLabel"),
    help: GitLabMessages.text("settings.readyLabel.help"),
    default: DEFAULT_READY_LABEL,
    section: GitLabMessages.text("settings.stages"),
  },
  {
    type: "list",
    name: "serviceAccounts",
    label: GitLabMessages.text("settings.serviceAccounts"),
    help: GitLabMessages.text("settings.serviceAccounts.help"),
    default: [...DEFAULT_SERVICE_ACCOUNTS],
    section: GitLabMessages.text("settings.stages"),
  },
  {
    type: "toggle",
    name: "allowWrites",
    label: GitLabMessages.text("settings.allowWrites"),
    help: GitLabMessages.text("settings.allowWrites.help"),
    default: false,
    section: GitLabMessages.text("settings.writes"),
  },
]

/** The settings as the plugin reads them: every field may be missing from an older file. */
const SavedSettings = Schema.Struct({
  url: Schema.optionalKey(Schema.NullOr(Schema.String)),
  readyLabel: Schema.optionalKey(Schema.NullOr(Schema.String)),
  serviceAccounts: Schema.optionalKey(Schema.NullOr(Schema.Array(Schema.String))),
  pollEverySeconds: Schema.optionalKey(Schema.NullOr(Schema.Number)),
  syncQueries: Schema.optionalKey(Schema.NullOr(Schema.Array(Schema.String))),
  allowWrites: Schema.optionalKey(Schema.NullOr(Schema.Boolean)),
})

export interface GitLabSettings {
  /** The instance's address, `null` until it is set (or when it is not an http(s) address). */
  readonly url: string | null
  readonly readyLabel: string
  readonly serviceAccounts: ReadonlyArray<string>
  readonly pollEverySeconds: number
  /**
   * The queries whose merge requests are synced, each a filter as text (`shared/filter.ts`), in
   * the order written, each once; none syncs nothing.
   */
  readonly syncQueries: ReadonlyArray<string>
  /**
   * Whether Daive may write on GitLab (post a review), each write still confirmed by me. Off unless
   * I turn it on, or the project fixes it.
   */
  readonly allowWrites: boolean
}

/** The settings of `saved`, the defaults filled; a value out of its bounds is brought within. */
export const settingsOf = (saved: typeof SavedSettings.Type): GitLabSettings => {
  const url = (saved.url ?? "").trim()
  const label = (saved.readyLabel ?? "").trim()
  const every = saved.pollEverySeconds ?? POLL_EVERY_SECONDS.default
  return {
    url: url !== "" && originOf(url) !== "" ? url : null,
    readyLabel: label === "" ? DEFAULT_READY_LABEL : label,
    serviceAccounts: (saved.serviceAccounts ?? DEFAULT_SERVICE_ACCOUNTS)
      .map((prefix) => prefix.trim())
      .filter((prefix) => prefix !== ""),
    pollEverySeconds: Number.isFinite(every)
      ? Math.min(POLL_EVERY_SECONDS.max, Math.max(POLL_EVERY_SECONDS.min, Math.round(every)))
      : POLL_EVERY_SECONDS.default,
    syncQueries: [
      ...new Set(
        (saved.syncQueries ?? DEFAULT_SYNC_QUERIES)
          .map((query) => query.trim())
          .filter((query) => query !== ""),
      ),
    ],
    allowWrites: saved.allowWrites === true,
  }
}

/** The settings now; a value that does not decode reads as missing. */
export const readSettings: Effect.Effect<GitLabSettings, never, PluginSettings> = Effect.gen(
  function* () {
    const settings = yield* PluginSettings
    const saved: typeof SavedSettings.Type = yield* settings
      .read(SavedSettings)
      .pipe(Effect.orElseSucceed(() => ({})))
    return settingsOf(saved)
  },
)

/**
 * Where to read, or `null` while the address or the token is missing. The token is read from the
 * vault each time, and never kept.
 */
export const readConnection: Effect.Effect<Connection | null, never, PluginSettings> = Effect.gen(
  function* () {
    const { url } = yield* readSettings
    if (url === null) return null
    const token = yield* (yield* PluginSettings).secret("token")
    return token === null ? null : { url, token }
  },
)
