import { pluginRoute } from "@daive/sdk/web"
import { PLUGIN_ID } from "./data/atoms.ts"

/** The list of my agents. */
export const listRoute = (): string => pluginRoute(PLUGIN_ID)

/** The editor of the agent `name`. */
export const editorRoute = (name: string): string => pluginRoute(PLUGIN_ID, `/a/${name}`)

/** The editor of the draft `id` on disk; `claude` opens its author beside it. */
export const draftRoute = (id: string, claude = false): string =>
  pluginRoute(PLUGIN_ID, `/d/${id}${claude ? "?claude=1" : ""}`)

/**
 * "New agent": a draft made at once, empty, from a template, a copy of `from`, or what a proposal
 * put in the editor; `claude` opens its author beside it.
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
