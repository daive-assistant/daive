import { definePlugin } from "@daive/sdk/plugin"
import { GitLabRpcs } from "./index.ts"
import { PLUGIN_ID } from "./model.ts"
import { SETTINGS } from "./settings.ts"

/**
 * The GitLab plugin, declared once: its RPCs and its settings, which every side and the tests take
 * by reference. `GitLab` is the server's service (`application/gitlab.ts`).
 */
export const GitLabPlugin = definePlugin(PLUGIN_ID, { rpcs: GitLabRpcs, settings: SETTINGS })
