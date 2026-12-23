import { CORE_SOURCE, type SessionSpec, SPACE_SESSION_KIND } from "@daive/sdk/contracts"

/** Whether `spec` is Buddy's, the session of a space: the core alone opens one (`Spaces.buddy`). */
const isBuddy = (spec: Pick<SessionSpec, "origin">): boolean =>
  spec.origin?.plugin === CORE_SOURCE && spec.origin.kind === SPACE_SESSION_KIND

/**
 * Whether the session of `spec` is one I opened myself: `CreateSession`, or « New session » of the
 * launch dialog (the core's `session` kind, launched by my gesture). Only such a session gets the
 * tools the core registers `"mine"` (`core_find_actions`, `core_runs`): never the session of an
 * agent or a script, of an Author (`daiveTools`), of a plugin outside a run (`origin`), of a rule
 * (`behind: "rule"`), nor of a run launched from a session (`gesture: false`). Read on the spec
 * kept in `sessions.json`, so the answer holds after a restart. Buddy's, which I open from a space
 * of the Focus mode, is mine too.
 */
export const isMine = (spec: SessionSpec): boolean =>
  spec.daiveTools === undefined &&
  (spec.run === undefined
    ? spec.origin === undefined || isBuddy(spec)
    : spec.action?.startsWith("session:") === true) &&
  spec.grant.behind === "me" &&
  spec.grant.gesture &&
  spec.grant.depth > 0
