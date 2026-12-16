import { Atom } from "effect/reactivity"
import { DaiveClient } from "./client.ts"
import { watchAtom } from "./watch.ts"

/**
 * Every plugin the project lists and whether it runs (`WatchPlugins`): one subscription for the
 * app and its plugins, alive across pages.
 */
export const pluginsAtom = watchAtom(DaiveClient, "WatchPlugins", undefined).pipe(Atom.keepAlive)

/**
 * The workspaces of this Daive, with what git says of them now (`WatchWorkspaces`): one
 * subscription for the app and its plugins, alive across pages.
 */
export const workspacesAtom = watchAtom(DaiveClient, "WatchWorkspaces", undefined).pipe(
  Atom.keepAlive,
)
