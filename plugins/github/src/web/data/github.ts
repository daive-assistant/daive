import {
  DaiveClient,
  type NavBadge,
  pluginClient,
  sourceStatusAtom,
  watchAtom,
} from "@daive/sdk/web"
import { AsyncResult, Atom } from "effect/reactivity"
import { GitHubMessages } from "../../messages.ts"
import { GitHubPlugin } from "../../shared/plugin.ts"
import { badgeStateOf } from "../model/list.ts"

/** The client of the plugin's RPCs, on its own WebSocket. */
export const GitHubClient = pluginClient(GitHubPlugin)

/**
 * The views with their pull requests, my views and filters, and whether GitHub is configured:
 * one subscription, alive across pages.
 */
export const viewsAtom = watchAtom(GitHubClient, "WatchPullRequestViews", undefined).pipe(
  Atom.keepAlive,
)

/**
 * How the reads of the list go: the instance of the synced pull requests, which every view
 * filters; none before the core said.
 */
export const syncAtom = sourceStatusAtom(GitHubPlugin, "synced")

/** The copied issues, alive across pages; and how their reads go. */
export const issuesAtom = watchAtom(GitHubClient, "WatchIssues", undefined).pipe(Atom.keepAlive)
export const issuesSyncAtom = sourceStatusAtom(GitHubPlugin, "issues")

/** Reads one instance of a source now; answers once its read ended. */
export const refreshAtom = DaiveClient.mutation("RefreshDataSource")

/** Makes or changes a view of mine; the views' subscription brings it back. */
export const saveViewAtom = GitHubClient.mutation("SavePullRequestView")

/** Removes a view of mine. */
export const deleteViewAtom = GitHubClient.mutation("DeletePullRequestView")

/** Makes or changes a filter of mine ("Advanced filters"); the views' subscription brings it back. */
export const saveFilterAtom = GitHubClient.mutation("SavePullRequestFilter")

/** Removes a filter of mine. */
export const deleteFilterAtom = GitHubClient.mutation("DeletePullRequestFilter")

/** The pull requests Daive holds whose reference, title, branch or author match, for the palette. */
export const matchesAtom = Atom.family((query: string) =>
  GitHubClient.query("ListPullRequestMatches", { query }),
)

/**
 * The badge of Pull requests in the sidebar: how many need me, none when none does, and a mark
 * that says so while the synced pull requests cannot be read (never the count of an earlier read).
 */
export const attentionBadgeAtom = Atom.make((get): NavBadge | null => {
  const failing = get(syncAtom).some((one) => one.state === "failing")
  const views = get(viewsAtom)
  const state = badgeStateOf(
    failing,
    AsyncResult.isSuccess(views) && views.value._tag === "Ready" ? views.value : null,
  )
  if (state === null) return null
  return state._tag === "Unreadable"
    ? { count: 0, tone: "waiting", unreadable: GitHubMessages.text("list.notRead") }
    : { count: state.count, tone: "waiting" }
})
