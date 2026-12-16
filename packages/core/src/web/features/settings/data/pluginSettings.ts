import { DaiveClient, watchAtom } from "@daive/sdk/web"
import { Atom } from "effect/reactivity"

/**
 * Settings › Plugins as the server keeps it (`WatchPluginSettings`): one tab per plugin that
 * declares settings, its secrets as statuses only, the fields the project fixes named. Followed
 * live, again after a lost connection.
 */
export const pluginSettingsAtom = watchAtom(DaiveClient, "WatchPluginSettings", undefined).pipe(
  Atom.keepAlive,
)

export const setPluginSettingsAtom = DaiveClient.mutation("SetPluginSettings")

/** Write-only: a status comes back, never the value. */
export const setPluginSecretAtom = DaiveClient.mutation("SetPluginSecret")

/** "Test connection", on the saved values. */
export const checkPluginSettingsAtom = DaiveClient.mutation("CheckPluginSettings")
