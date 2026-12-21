import { DaiveClient, pluginClient, sourceStatusAtom, watchAtom } from "@daive/sdk/web"
import { Atom } from "effect/reactivity"
import { LinearPlugin } from "../../shared/index.ts"

/** The client of the plugin's RPCs, on its own WebSocket. */
export const LinearClient = pluginClient(LinearPlugin)

/** Whether Linear is set up, who I am there and how the copy goes: alive across pages. */
export const linearAtom = watchAtom(LinearClient, "WatchLinear", undefined).pipe(Atom.keepAlive)

/** The issues of a view (`mine`, `all`), 500 at most, and how many match. */
export const issuesAtom = Atom.family((view: string) =>
  watchAtom(LinearClient, "WatchIssues", { view }).pipe(Atom.keepAlive),
)

/** How the reads of the copy go; none before the core said, or while no key is set. */
export const syncAtom = sourceStatusAtom(LinearPlugin, "synced")

/** Reads one instance of a source now; answers once its read ended. */
export const refreshAtom = DaiveClient.mutation("RefreshDataSource")
