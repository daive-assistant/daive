/**
 * The subject of "New session", to launch a session without writing it by hand
 * (`Host.launch({ targets: [], subject: NEW_SESSION })`), and the core's action kind that opens one.
 * They live in the contracts, which the core's pure models read; the web entry gives them to a plugin.
 */
export { NEW_SESSION, SESSION_ACTION_KIND } from "../contracts/index.ts"
