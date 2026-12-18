/**
 * The triggers context: the rules (the person's own, owner `core`, and those plugins save for
 * them), their firings, and the one engine that fires them on events, and launches what a plugin
 * launches alone, within the guardrails of Settings › Automations. It launches through the runs'
 * `Launcher` alone, tells the person what waits for them and which rule no longer starts alone
 * through a port (`AutomationNotices`), and reads the actions of now through another
 * (`ActionsNow`), both filled by the app.
 */
import { Layer } from "effect"
import { Rules } from "./application/Rules.ts"
import { StandingNoticesLive } from "./application/StandingNotices.ts"
import { TriggerEngine } from "./application/TriggerEngine.ts"
import { WaitingNoticesLive } from "./application/WaitingNotices.ts"

export { SilentAutomationNotices } from "./adapters/SilentAutomationNotices.ts"
export { Rules, ruleViewsOf, type StartChoice } from "./application/Rules.ts"
export { rulesFacetOf } from "./application/rulesFacet.ts"
export { TriggerEngine } from "./application/TriggerEngine.ts"
export { triggersFacetOf } from "./application/triggersFacet.ts"
export {
  AUTOMATION_CHANGED_KIND,
  AUTOMATION_NOTICE_KINDS,
  AUTOMATION_WAITING_KIND,
  AUTOMATIONS_PAGE,
  automationNoticeKey,
  changedNoticeKey,
  rulePageOf,
} from "./domain/notices.ts"
export {
  firingsFileV1toV2,
  rulesFileV1toV2,
  ruleV1toV2,
} from "./domain/ruleMigrations.ts"
export {
  FIRINGS_FILE_NAME,
  FIRINGS_FILE_SPEC,
  RULES_FILE_NAME,
  RULES_FILE_SPEC,
} from "./domain/rules.ts"
export { ActionsNow } from "./ports/ActionsNow.ts"
export { AutomationNotices } from "./ports/AutomationNotices.ts"
export { TriggerHandlers } from "./rpc/handlers.ts"

/**
 * The rules, kept in the home, what waits and what no longer starts alone told, and the engine
 * that fires them. Needs the `AutomationNotices` port (given by the app from the notifications),
 * the `ActionsNow` port (given by the app from the catalog), `Home`, `Events`, the runs'
 * `Launcher`, `Runs` and `RunStore`, and `Preferences`.
 */
export const TriggersLive = TriggerEngine.layer.pipe(
  Layer.provideMerge(Layer.merge(WaitingNoticesLive, StandingNoticesLive)),
  Layer.provideMerge(Rules.layer),
)
