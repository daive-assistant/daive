import type { DataSourceStatus } from "@daive/sdk/contracts"
import { DaiveClient, watchAtom } from "@daive/sdk/web"
import { AsyncResult, Atom } from "effect/reactivity"

/**
 * Every instance of every data source the plugins read, as the server watches them: the
 * sidebar's sync mark, the palette's note, Settings › Data sources. Followed live, again after a
 * lost connection.
 */
export const sourcesAtom = watchAtom(DaiveClient, "WatchDataSources", undefined).pipe(
  Atom.keepAlive,
)

/** The instances whose read fails now: what they bring may be missing or old. None until read. */
export const failingSourcesAtom = Atom.make((get): ReadonlyArray<DataSourceStatus> => {
  const sources = get(sourcesAtom)
  return AsyncResult.isSuccess(sources)
    ? sources.value.filter((source) => source.state === "failing")
    : []
})

/** Reads one instance now (`id`), or every one; answers once those reads ended. */
export const refreshSourceAtom = DaiveClient.mutation("RefreshDataSource")

/** Closes a channel and opens it again now; answers at once, its status says how it goes. */
export const reconnectChannelAtom = DaiveClient.mutation("ReconnectChannel")

/**
 * Says where this page of Daive stands (shown, hidden, leaving): the pace of the reads. Kept
 * alive: the page says it is leaving as it unmounts.
 */
export const setPresenceAtom = DaiveClient.mutation("SetPresence").pipe(Atom.keepAlive)

/** What each plugin's store holds now, read when Settings › Data sources opens. */
export const storeInfoAtom = DaiveClient.query("ListStoreInfo", undefined)

/** Empties a plugin's store and reads its sources again in full. */
export const rebuildStoreAtom = DaiveClient.mutation("RebuildStore")
