import { type Launchable, operationToolName } from "@daive/sdk/contracts"
import { definePlugin } from "@daive/sdk/plugin"
import { EVENTS } from "./events.ts"
import { KnowledgeRpcs } from "./rpcs.ts"
import { SETTINGS } from "./settings.ts"
import { FEEDING_TOOLS, TOOLS } from "./tools.ts"

export const PLUGIN_ID = "knowledge"

/**
 * The Knowledge plugin, declared once, which every side takes by reference. It has no `store`: the
 * graph is the person's own Neo4j, the truth and not a cache.
 */
export const KnowledgePlugin = definePlugin(PLUGIN_ID, {
  rpcs: KnowledgeRpcs,
  settings: SETTINGS,
  events: EVENTS,
  tools: TOOLS,
})

/** Whether an agent that names `tools` can feed the base by itself. */
export const canFeed = ({ tools }: Pick<Launchable, "tools">): boolean => {
  const given = (tools ?? []).map(operationToolName)
  return FEEDING_TOOLS.every((name) => given.includes(KnowledgePlugin.tools[name].fullName))
}
