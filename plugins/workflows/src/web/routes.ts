import { pluginRoute } from "@daive/sdk/web"
import { PLUGIN_ID } from "./data/atoms.ts"

/** The list of my workflows. */
export const listRoute = (): string => pluginRoute(PLUGIN_ID)

/** The workflow `name`: its steps and what is wrong with it. */
export const workflowRoute = (name: string): string =>
  pluginRoute(PLUGIN_ID, `/w/${encodeURIComponent(name)}`)
