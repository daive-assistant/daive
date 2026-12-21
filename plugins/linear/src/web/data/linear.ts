import { DaiveClient, pluginClient, sourceStatusAtom, watchAtom } from "@daive/sdk/web"
import { Atom } from "effect/reactivity"
import { LinearPlugin } from "../../shared/index.ts"

/** The client of the plugin's RPCs, on its own WebSocket. */
export const LinearClient = pluginClient(LinearPlugin)

/** Whether Linear is set up, who I am there, my views and how the copy goes: alive across pages. */
export const linearAtom = watchAtom(LinearClient, "WatchLinear", undefined).pipe(Atom.keepAlive)

/** The key of a list: its view and its filter, as one text (a family compares its keys by value). */
export const issuesKeyOf = (view: string, filter: string): string => `${view}\u0000${filter}`

/**
 * The issues of a view that pass a filter (`issuesKeyOf`), 500 at most, and how many match. Kept
 * while shown: another filter is another subscription.
 */
export const issuesAtom = Atom.family((key: string) => {
  const at = key.indexOf("\u0000")
  return watchAtom(LinearClient, "WatchIssues", {
    view: key.slice(0, at),
    filter: key.slice(at + 1),
  })
})

/** How the reads of the copy go; none before the core said, or while no key is set. */
export const syncAtom = sourceStatusAtom(LinearPlugin, "synced")

/** Reads one instance of a source now; answers once its read ended. */
export const refreshAtom = DaiveClient.mutation("RefreshDataSource")

/** Makes or changes a view of mine; `WatchLinear` brings it back. */
export const saveViewAtom = LinearClient.mutation("SaveIssueView")

/** Removes a view of mine. */
export const removeViewAtom = LinearClient.mutation("RemoveIssueView")

/**
 * The page of an issue by its key: the issue from the copy at once, its comments once read, kept
 * current while shown. The server keeps an issue outside the copy read meanwhile.
 */
export const issueAtom = Atom.family((key: string) =>
  watchAtom(LinearClient, "WatchIssue", { key }),
)
