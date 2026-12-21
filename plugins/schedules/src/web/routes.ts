import { pluginRoute } from "@daive/sdk/web"
import { PLUGIN_ID } from "./data/atoms.ts"

/** The page of the schedules; with `name`, the pane of that one; with `edit`, its form. */
export const schedulesRoute = (name?: string | null, edit = false): string => {
  const query = new URLSearchParams()
  if (name !== undefined && name !== null) query.set("name", name)
  if (edit) query.set("edit", "1")
  const search = query.toString()
  return pluginRoute(PLUGIN_ID, search === "" ? "/" : `?${search}`)
}
