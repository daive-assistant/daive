import { hrefOf, pluginRoute } from "@daive/sdk/web"

/** The plugin's id: its pages are under `/p/mcp-tools`. */
export const PLUGIN_ID = "mcp-tools"

/** The plugin the scripts live in, which this one depends on. */
export const SCRIPTS = "scripts"

/** The page of the tool `name`. */
export const toolRoute = (name: string): string =>
  pluginRoute(PLUGIN_ID, `/t/${encodeURIComponent(name)}`)

export const toolHref = (name: string): string => hrefOf(toolRoute(name))

export const listHref = (): string => hrefOf(pluginRoute(PLUGIN_ID))

/** The page of the script `name`, in Scripts. */
export const scriptHref = (name: string): string =>
  hrefOf(pluginRoute(SCRIPTS, `/s/${encodeURIComponent(name)}`))

/** A new script, written with Claude, in Scripts. */
export const writeScriptHref = (): string => hrefOf(pluginRoute(SCRIPTS, "/new?claude=1"))

/** `Promote a script`, opened on the script `name`. */
export const promoteRoute = (script: string): string =>
  `${pluginRoute(PLUGIN_ID)}?promote=${encodeURIComponent(script)}`
