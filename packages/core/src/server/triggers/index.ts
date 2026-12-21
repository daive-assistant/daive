/**
 * The triggers context: the rules (the person's own, owner `core`, and those plugins save for
 * them), their firings, and the one engine that fires them on events, and launches what a plugin
 * launches alone, within the guardrails of Settings › Automations. It launches through the runs'
 * `Launcher` alone (what it launches waits in the queue), tells the person which rule no longer
 * starts alone through a port (`AutomationNotices`), reads the actions of now through another
 * (`ActionsNow`), and whether a rule's owner is here through a third (`RuleOwners`), all filled
 * by the app.
 */
import { Layer } from "effect"
import { DryRunNoticesLive } from "./application/DryRunNotices.ts"
import { Rules } from "./application/Rules.ts"
import { StandingNoticesLive } from "./application/StandingNotices.ts"
import { TriggerEngine } from "./application/TriggerEngine.ts"

export { SilentAutomationNotices } from "./adapters/SilentAutomationNotices.ts"
export { Rules, ruleViewsOf, type StartChoice } from "./application/Rules.ts"
export { rulesFacetOf } from "./application/rulesFacet.ts"
export { TriggerEngine } from "./application/TriggerEngine.ts"
export { triggersFacetOf } from "./application/triggersFacet.ts"
export {
  AUTOMATION_CHANGED_KIND,
  AUTOMATION_DRY_RUNS_KIND,
  AUTOMATION_FELL_BACK_KIND,
  AUTOMATION_NOTICE_KINDS,
  AUTOMATIONS_PAGE,
  changedNoticeKey,
  dryRunsNoticeKey,
  fellBackNoticeKey,
  rulePageOf,
} from "./domain/notices.ts"
export {
  firingsFileV1toV2,
  firingsFileV2toV3,
  rulesFileV1toV2,
  ruleV1toV2,
} from "./domain/ruleMigrations.ts"
export {
  FIRINGS_FILE_NAME,
  FIRINGS_FILE_SPEC,
  RULES_FILE_NAME,
  RULES_FILE_SPEC,
  whyNotAlone,
} from "./domain/rules.ts"
export { ActionsNow } from "./ports/ActionsNow.ts"
export { AutomationNotices } from "./ports/AutomationNotices.ts"
export { RuleOwners } from "./ports/RuleOwners.ts"
export { TriggerHandlers } from "./rpc/handlers.ts"

/**
 * The rules, kept in the home, what no longer starts alone and what dry runs wait for me told, and
 * the engine that fires them. Needs the `AutomationNotices` port (given by the app from the notifications),
 * the `ActionsNow` port (given by the app from the catalog), the `RuleOwners` port (given by the
 * app from the plugins), `Home`, `Events`, the runs'
 * `Launcher`, `Runs` and `RunStore`, and `Preferences`.
 */
export const TriggersLive = TriggerEngine.layer.pipe(
  Layer.provideMerge(Layer.merge(StandingNoticesLive, DryRunNoticesLive)),
  Layer.provideMerge(Rules.layer),
)
