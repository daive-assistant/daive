import { pluginRoute } from "@daive/sdk/web"
import { PLUGIN_ID } from "./data/atoms.ts"

/** The list of my workflows. */
export const listRoute = (): string => pluginRoute(PLUGIN_ID)

/** The workflow `name`: its steps and what is wrong with it. */
export const workflowRoute = (name: string): string =>
  pluginRoute(PLUGIN_ID, `/w/${encodeURIComponent(name)}`)

/** The bench of the draft `id`. */
export const benchRoute = (id: string): string =>
  pluginRoute(PLUGIN_ID, `/b/${encodeURIComponent(id)}`)

/**
 * « New »: the bench of a draft not made yet (my first change makes it), empty or from a
 * template; `claude`: with Claude unfolded beside it (« Create with Claude »).
 */
export const newRoute = (
  options: { readonly template?: string; readonly claude?: boolean } = {},
): string => {
  const query = new URLSearchParams()
  if (options.template !== undefined) query.set("template", options.template)
  if (options.claude === true) query.set("claude", "1")
  const search = query.toString()
  return pluginRoute(PLUGIN_ID, search === "" ? "/new" : `/new?${search}`)
}
