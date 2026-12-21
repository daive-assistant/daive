import { pluginRoute } from "@daive/sdk/web"
import { PLUGIN_ID } from "./data/atoms.ts"

/** What the page opens besides a schedule: its form (`edit`), its pause (`pause`), the line (`write`). */
export interface RouteOptions {
  readonly edit?: boolean
  readonly pause?: boolean
  readonly write?: boolean
}

/**
 * The page of the schedules; with `name`, the pane of that one; with `edit`, its form; with
 * `pause`, its pause's choices; with `write`, the line to write a new one, focused.
 */
export const schedulesRoute = (name?: string | null, options: RouteOptions = {}): string => {
  const query = new URLSearchParams()
  if (name !== undefined && name !== null) query.set("name", name)
  if (options.edit === true) query.set("edit", "1")
  if (options.pause === true) query.set("pause", "1")
  if (options.write === true) query.set("write", "1")
  const search = query.toString()
  return pluginRoute(PLUGIN_ID, search === "" ? "/" : `?${search}`)
}
