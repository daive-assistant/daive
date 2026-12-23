import { AsyncResult, Atom } from "effect/reactivity"
import type { ChannelStatus, DataSourceStatus } from "../contracts/index.ts"
import { channelId } from "../contracts/index.ts"
import type { AnyPluginHandle } from "../plugin/index.ts"
import { DaiveClient } from "./client.ts"
import { watchAtom } from "./watch.ts"

/**
 * Every instance of every data source, as the core follows them (`WatchDataSources`): one
 * subscription for the app and its plugins, alive across pages.
 */
const dataSourcesAtom = watchAtom(DaiveClient, "WatchDataSources", undefined).pipe(Atom.keepAlive)

/**
 * Every channel the plugins open to their services, as the core follows them (`WatchChannels`):
 * one subscription for the app and its plugins, alive across pages.
 */
export const channelsAtom = watchAtom(DaiveClient, "WatchChannels", undefined).pipe(Atom.keepAlive)

/** The channel `name` of the plugin `plugin` among `all`, its first one without a name. */
export const channelStatusOf = (
  all: ReadonlyArray<ChannelStatus>,
  plugin: string,
  name?: string,
): ChannelStatus | null =>
  all.find(
    (one) => one.owner === plugin && (name === undefined || one.id === channelId(plugin, name)),
  ) ?? null

const channelByKey = Atom.family((key: string) => {
  const [plugin = "", name] = key.split("\u0000")
  return Atom.make((get): ChannelStatus | null => {
    const all = get(channelsAtom)
    return AsyncResult.isSuccess(all) ? channelStatusOf(all.value, plugin, name) : null
  })
})

/**
 * Where the channel of a plugin stands (`channelAtom(Chat)`; `name` for one that has several):
 * `null` before the core said, or when it opens none. What `syncLineOf` takes beside the status of
 * a source that channel speaks for.
 */
export const channelAtom = (
  plugin: Pick<AnyPluginHandle, "id">,
  name?: string,
): Atom.Atom<ChannelStatus | null> =>
  channelByKey(name === undefined ? plugin.id : `${plugin.id}\u0000${name}`)

/** The instances of the source `source` of the plugin `plugin`, among `all`. */
export const sourceStatusesOf = (
  all: ReadonlyArray<DataSourceStatus>,
  plugin: string,
  source: string,
): ReadonlyArray<DataSourceStatus> =>
  all.filter((one) => one.owner === plugin && one.source === source)

const byKey = Atom.family((key: string) => {
  const [plugin = "", source = ""] = key.split("\u0000")
  return Atom.make((get): ReadonlyArray<DataSourceStatus> => {
    const all = get(dataSourcesAtom)
    return AsyncResult.isSuccess(all) ? sourceStatusesOf(all.value, plugin, source) : []
  })
})

/**
 * How the reads of the source `source` of a plugin go (`sourceStatusAtom(Incidents, "open")`): one
 * status per open instance, none before the core said or while none is open (the plugin is not
 * configured). What its sync line shows, and what its refresh button reads again
 * (`RefreshDataSource` of each `id`).
 */
export const sourceStatusAtom = (
  plugin: Pick<AnyPluginHandle, "id">,
  source: string,
): Atom.Atom<ReadonlyArray<DataSourceStatus>> => byKey(`${plugin.id}\u0000${source}`)
