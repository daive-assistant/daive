import { DaiveClient } from "@daive/sdk/web"
import { Atom } from "effect/reactivity"

/** My Reload of a plugin: swapped as a save swaps it (`ReloadPlugin`). */
export const reloadPluginAtom = DaiveClient.mutation("ReloadPlugin")

/** Turns a plugin on or off on this machine (`SetPluginEnabled`). */
export const setPluginEnabledAtom = DaiveClient.mutation("SetPluginEnabled")

/** Asks the `daive` command that watches the server to start it again (`RestartDaive`). */
export const restartDaiveAtom = DaiveClient.mutation("RestartDaive")

/** Whether the "Restart Daive?" confirmation is open: the Plugins page and the palette open it. */
export const restartDialogAtom = Atom.make(false).pipe(Atom.keepAlive)
