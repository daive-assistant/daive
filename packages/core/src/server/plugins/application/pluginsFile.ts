import { Schema } from "effect"

export const PLUGINS_FILE_NAME = "plugins.json"
const PLUGINS_FILE_VERSION = 1

/**
 * `plugins.json` v1: the plugins I turned off, by id. On this machine, never in the project, whose
 * list says what is installed for everyone. An id the project no longer lists stays: listed again,
 * the plugin is as I left it.
 */
const PluginsFile = Schema.Struct({
  version: Schema.Literal(PLUGINS_FILE_VERSION),
  off: Schema.Array(Schema.String),
})

/** How `plugins.json` is opened through `Home.file`. */
export const PLUGINS_FILE_SPEC = {
  schema: PluginsFile,
  version: PLUGINS_FILE_VERSION,
  empty: { version: PLUGINS_FILE_VERSION, off: [] },
} as const
