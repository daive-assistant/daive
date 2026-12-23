import { definePlugin } from "@daive/sdk/plugin"
import { EVENTS } from "./events.ts"
import { GitHubRpcs } from "./index.ts"
import { PLUGIN_ID } from "./model.ts"
import { SETTINGS } from "./settings.ts"
import { GITHUB_STORE } from "./store.ts"

/**
 * The GitHub plugin, declared once: its RPCs, its settings, its store and the events it records
 * about a pull request or an issue with their notices, which every side and the tests take by reference.
 * `GitHub` is the server's service (`application/github.ts`).
 */
export const GitHubPlugin = definePlugin(PLUGIN_ID, {
  rpcs: GitHubRpcs,
  settings: SETTINGS,
  store: GITHUB_STORE,
  events: EVENTS,
})
