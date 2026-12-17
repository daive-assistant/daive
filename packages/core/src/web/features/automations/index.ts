/**
 * Automations: the rules of mine that launch an action when an event happens, what waits for my
 * go-ahead and what came of each firing (`routes.ts`: the page, the editor and Settings ›
 * Automations), the sidebar entry with the count of what waits (`nav.ts`), and what other features
 * read of them.
 */
export { automationsAtom, waitingBadgeAtom } from "./data/automations.ts"
export { AutomationsWebMessages } from "./messages.ts"
export { NEW_RULE_ROUTE } from "./model/editor.ts"
