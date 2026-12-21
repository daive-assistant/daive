import type { Subject } from "../actions/Action.ts"

/** The core's own action kind that opens a session. */
export const SESSION_ACTION_KIND = "session"

/**
 * "New session": the core's session in a workspace's own folder. What a plugin launches
 * (`Host.launch({ targets: [], subject: NEW_SESSION })`) to open one without writing the subject
 * by hand.
 */
export const NEW_SESSION: Subject = { kind: SESSION_ACTION_KIND, name: "new" }
