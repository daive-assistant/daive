import { pluginRoute } from "@daive/sdk/web"
import { PLUGIN_ID } from "./data/scripts.ts"

/** The list of my scripts. */
export const listRoute = (): string => pluginRoute(PLUGIN_ID)

/**
 * The editor of the script `name`. Under `/s/`: a script may be called `new`, and its editor is
 * not the one of a new script. `claude` unfolds Claude beside it.
 */
export const editorRoute = (name: string, claude = false): string =>
  pluginRoute(PLUGIN_ID, `/s/${encodeURIComponent(name)}${claude ? "?claude=1" : ""}`)

/** The editor of the draft `id`; `claude` unfolds Claude beside it. */
export const draftRoute = (id: string, claude = false): string =>
  pluginRoute(PLUGIN_ID, `/d/${encodeURIComponent(id)}${claude ? "?claude=1" : ""}`)

/**
 * "New script": the editor of a draft not made yet (my first change makes it), from a starter (`starter`, the blank one without it) or a
 * copy of the script `from`; `claude` ("Create with Claude") unfolds Claude beside it.
 */
export const newRoute = (
  options: { readonly starter?: string; readonly from?: string; readonly claude?: boolean } = {},
): string => {
  const query = new URLSearchParams()
  if (options.starter !== undefined) query.set("starter", options.starter)
  if (options.from !== undefined) query.set("from", options.from)
  if (options.claude === true) query.set("claude", "1")
  const search = query.toString()
  return pluginRoute(PLUGIN_ID, search === "" ? "/new" : `/new?${search}`)
}
