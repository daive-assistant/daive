import { pluginRoute } from "@daive/sdk/web"
import { PLUGIN_ID } from "./data/atoms.ts"

/** The list of my templates. */
export const listRoute = (): string => pluginRoute(PLUGIN_ID)

/** The editor of the template `name`; `claude` unfolds Claude beside it. */
export const templateRoute = (name: string, claude = false): string =>
  pluginRoute(PLUGIN_ID, `/t/${name}${claude ? "?claude=1" : ""}`)

/** The editor of the draft `id`; `claude` unfolds Claude beside it. */
export const draftRoute = (id: string, claude = false): string =>
  pluginRoute(PLUGIN_ID, `/d/${id}${claude ? "?claude=1" : ""}`)
