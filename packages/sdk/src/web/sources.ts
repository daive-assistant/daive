import { AsyncResult, Atom } from "effect/reactivity"
import type { DataSourceStatus } from "../contracts/index.ts"
import type { AnyPluginHandle } from "../plugin/index.ts"
import { DaiveClient } from "./client.ts"
import { watchAtom } from "./watch.ts"

/**
 * Every instance of every data source, as the core follows them (`WatchDataSources`): one
 * subscription for the app and its plugins, alive across pages.
 */
const dataSourcesAtom = watchAtom(DaiveClient, "WatchDataSources", undefined).pipe(Atom.keepAlive)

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
