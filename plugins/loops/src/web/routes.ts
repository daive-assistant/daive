import { pluginRoute } from "@daive/sdk/web"
import { LoopsPlugin } from "../shared/plugin.ts"

/** The list of my loops. */
export const listRoute = (): string => pluginRoute(LoopsPlugin.id)

/** The form of a new loop, filled in from the run `run` when there is one. */
export const newRoute = (run?: string): string =>
  pluginRoute(LoopsPlugin.id, run === undefined ? "/new" : `/new?run=${encodeURIComponent(run)}`)

/** The form of the loop `name` I keep. */
export const loopRoute = (name: string): string => pluginRoute(LoopsPlugin.id, `/l/${name}`)
