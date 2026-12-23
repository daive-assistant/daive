/**
 * Automations: the rules of mine that launch an action when an event happens and what came of each
 * firing (`routes.ts`: the page, the editor and Settings › Automations), the sidebar entry with the
 * count of their runs that wait for my go-ahead in the queue (`nav.ts`), and what other features
 * read of them.
 */
export { allowAloneAtom, automationsAtom, waitingBadgeAtom } from "./data/automations.ts"
export { AutomationsWebMessages } from "./messages.ts"
export { NEW_RULE_ROUTE, newRuleRouteOn } from "./model/editor.ts"
