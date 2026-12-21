import { definePlugin } from "@daive/sdk/plugin"

/**
 * The loops plugin, declared once, which every side takes by reference. It declares no settings,
 * store, events nor notices: a loop is a run of the core, told by the core's own notices. Its calls
 * (`LoopRpcs`) join the handle with the server that answers them.
 */
export const LoopsPlugin = definePlugin("loops", {})
