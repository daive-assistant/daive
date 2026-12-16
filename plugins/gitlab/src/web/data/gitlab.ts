import type { DataSourceStatus } from "@daive/sdk/contracts"
import { DaiveClient, type NavBadge, pluginClient, watchAtom } from "@daive/sdk/web"
import { AsyncResult, Atom } from "effect/reactivity"
import { GitLabMessages } from "../../messages.ts"
import { GitLabRpcs, PLUGIN_ID } from "../../shared/index.ts"
import { badgeStateOf, listSourcesOf } from "../model/list.ts"

/** The client of the plugin's RPCs, on its own WebSocket. */
export const GitLabClient = pluginClient(PLUGIN_ID, GitLabRpcs)

/**
 * The views with their merge requests, my views and filters, and whether GitLab is configured:
 * one subscription, alive across pages.
 */
export const viewsAtom = watchAtom(GitLabClient, "WatchMergeRequestViews", undefined).pipe(
  Atom.keepAlive,
)

/** Every instance of every data source, as the core watches them. */
const dataSourcesAtom = watchAtom(DaiveClient, "WatchDataSources", undefined).pipe(Atom.keepAlive)

/**
 * How the reads of the list go: the instances of the plugin's sources it reads (my merge requests,
 * one per view I made); none before the core said.
 */
export const syncAtom = Atom.make((get): ReadonlyArray<DataSourceStatus> => {
  const all = get(dataSourcesAtom)
  return AsyncResult.isSuccess(all) ? listSourcesOf(all.value) : []
})

/** Reads one instance of a source now; answers once its read ended. */
export const refreshAtom = DaiveClient.mutation("RefreshDataSource")

/** Makes or changes a view of mine; the views' subscription brings it back. */
export const saveViewAtom = GitLabClient.mutation("SaveMergeRequestView")

/** Removes a view of mine. */
export const deleteViewAtom = GitLabClient.mutation("DeleteMergeRequestView")

/** Makes or changes a filter of mine ("Advanced filters"); the views' subscription brings it back. */
export const saveFilterAtom = GitLabClient.mutation("SaveMergeRequestFilter")

/** Removes a filter of mine. */
export const deleteFilterAtom = GitLabClient.mutation("DeleteMergeRequestFilter")

/** The merge requests Daive holds whose reference, title, branch or author match, for the palette. */
export const matchesAtom = Atom.family((query: string) =>
  GitLabClient.query("ListMergeRequestMatches", { query }),
)

/**
 * The badge of Merge requests in the sidebar: how many need me, none when none does, and a mark
 * that says so while my merge requests cannot be read (never the count of an earlier read).
 */
export const attentionBadgeAtom = Atom.make((get): NavBadge | null => {
  const failing = get(syncAtom).some((one) => one.source === "mine" && one.state === "failing")
  const views = get(viewsAtom)
  const state = badgeStateOf(
    failing,
    AsyncResult.isSuccess(views) && views.value._tag === "Ready" ? views.value : null,
  )
  if (state === null) return null
  return state._tag === "Unreadable"
    ? { count: 0, tone: "waiting", unreadable: GitLabMessages.text("list.notRead") }
    : { count: state.count, tone: "waiting" }
})
