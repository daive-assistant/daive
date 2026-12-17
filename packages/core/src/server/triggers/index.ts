/**
 * The triggers context: the rules (the person's own, owner `core`, and those plugins save for
 * them), their firings, and the one engine that fires them on events, and launches what a plugin
 * launches alone, within the guardrails of Settings › Automations. It launches through the runs'
 * `Launcher` alone, and tells the person what waits for them through a port (`AutomationNotices`),
 * filled by the app.
 */
import { Layer } from "effect"
import { Rules } from "./application/Rules.ts"
import { TriggerEngine } from "./application/TriggerEngine.ts"
import { WaitingNoticesLive } from "./application/WaitingNotices.ts"

export { SilentAutomationNotices } from "./adapters/SilentAutomationNotices.ts"
export { Rules } from "./application/Rules.ts"
export { rulesFacetOf } from "./application/rulesFacet.ts"
export { TriggerEngine } from "./application/TriggerEngine.ts"
export { triggersFacetOf } from "./application/triggersFacet.ts"
export {
  AUTOMATION_NOTICE_KINDS,
  AUTOMATION_WAITING_KIND,
  AUTOMATIONS_PAGE,
  automationNoticeKey,
} from "./domain/notices.ts"
export { FIRINGS_FILE_NAME, RULES_FILE_NAME } from "./domain/rules.ts"
export { AutomationNotices } from "./ports/AutomationNotices.ts"
export { TriggerHandlers } from "./rpc/handlers.ts"

/**
 * The rules, kept in the home, what waits told, and the engine that fires them. Needs the
 * `AutomationNotices` port (given by the app from the notifications), `Home`, `Events`, the runs'
 * `Launcher`, `Runs` and `RunStore`, and `Preferences`.
 */
export const TriggersLive = TriggerEngine.layer.pipe(
  Layer.provideMerge(WaitingNoticesLive),
  Layer.provideMerge(Rules.layer),
)
