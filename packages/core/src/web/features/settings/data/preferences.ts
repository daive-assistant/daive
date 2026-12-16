import { DaiveClient, watchAtom } from "@daive/sdk/web"
import { Atom } from "effect/reactivity"

/**
 * The person's preferences as the server keeps them (`settings.json`), followed live: the theme,
 * the worktrees of a new workspace, the defaults of a new session.
 */
export const preferencesAtom = watchAtom(DaiveClient, "WatchPreferences", undefined).pipe(
  Atom.keepAlive,
)

/** A partial change of the preferences, each top-level key replaced whole. */
export const setPreferencesAtom = DaiveClient.mutation("SetPreferences")
