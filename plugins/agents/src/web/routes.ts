import { pluginRoute } from "@daive/sdk/web"
import { PLUGIN_ID } from "./data/atoms.ts"

/** The list of my agents. */
export const listRoute = (): string => pluginRoute(PLUGIN_ID)

/** The templates, to copy into an agent of my own. */
export const templatesRoute = (): string => pluginRoute(PLUGIN_ID, "/templates")

/** The editor of the agent `name`; `claude` opens its author beside it. */
export const editorRoute = (name: string, claude = false): string =>
  pluginRoute(PLUGIN_ID, `/a/${name}${claude ? "?claude=1" : ""}`)

/** The editor of the draft `id` on disk; `claude` opens its author beside it. */
export const draftRoute = (id: string, claude = false): string =>
  pluginRoute(PLUGIN_ID, `/d/${id}${claude ? "?claude=1" : ""}`)

/**
 * "New agent": the editor of a draft not made yet (my first change makes it), empty, from a
 * template or a copy of `from`; `claude` opens its author beside it.
 */
export const newRoute = (
  options: { readonly template?: string; readonly from?: string; readonly claude?: boolean } = {},
): string => {
  const query = new URLSearchParams()
  if (options.template !== undefined) query.set("template", options.template)
  if (options.from !== undefined) query.set("from", options.from)
  if (options.claude === true) query.set("claude", "1")
  const search = query.toString()
  return pluginRoute(PLUGIN_ID, search === "" ? "/new" : `/new?${search}`)
}
