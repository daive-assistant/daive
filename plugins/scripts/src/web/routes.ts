import { pluginRoute } from "@daive/sdk/web"
import { PLUGIN_ID } from "./data/scripts.ts"

/** The list of my scripts. */
export const listRoute = (): string => pluginRoute(PLUGIN_ID)

/**
 * The editor of the script `name`. Under `/s/`: a script may be called `new`, and its editor is
 * not the one of a new script.
 */
export const editorRoute = (name: string): string =>
  pluginRoute(PLUGIN_ID, `/s/${encodeURIComponent(name)}`)

/** "New script": empty, from a starter (`starter`), or a copy of the script `from`. */
export const newRoute = (
  options: { readonly starter?: string; readonly from?: string } = {},
): string => {
  const query = new URLSearchParams()
  if (options.starter !== undefined) query.set("starter", options.starter)
  if (options.from !== undefined) query.set("from", options.from)
  const search = query.toString()
  return pluginRoute(PLUGIN_ID, search === "" ? "/new" : `/new?${search}`)
}
