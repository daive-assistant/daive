import { definePlugin } from "@daive/sdk/plugin"
import { EVENTS } from "./events.ts"
import { GitLabRpcs } from "./index.ts"
import { PLUGIN_ID } from "./model.ts"
import { SETTINGS } from "./settings.ts"
import { GITLAB_STORE } from "./store.ts"

/**
 * The GitLab plugin, declared once: its RPCs, its settings, its store and the events it records
 * about a merge request with their notices, which every side and the tests take by reference.
 * `GitLab` is the server's service (`application/gitlab.ts`).
 */
export const GitLabPlugin = definePlugin(PLUGIN_ID, {
  rpcs: GitLabRpcs,
  settings: SETTINGS,
  store: GITLAB_STORE,
  events: EVENTS,
})
