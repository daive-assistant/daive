import { type Grant, ME_GRANT, ROOT } from "@daive/sdk/contracts"

/** What a session of version 1 says of who opened it, as far as its grant needs. */
interface V1Session {
  readonly unattended?: unknown
  readonly origin?: unknown
}

const isRecord = (raw: unknown): raw is Record<string, unknown> =>
  typeof raw === "object" && raw !== null && !Array.isArray(raw)

/**
 * The grant of a session kept before grants were. A run nobody launched opened it: nobody behind
 * it. No origin: I opened it (`CreateSession`, `ResumeSession`, « New session »). Otherwise a run
 * or a plugin opened it, and the file alone does not say I was behind it: `rule`, closed.
 * `maxMode: "auto"`: my mode of then is not known, and my mode of now caps what it launches.
 */
export const legacySessionGrant = (session: V1Session): Grant => {
  if (session.unattended === true) {
    return { ...ROOT, behind: "nobody", maxMode: "auto", gesture: false }
  }
  if (session.origin === undefined || session.origin === null) return ME_GRANT
  return { ...ROOT, behind: "rule", maxMode: "auto", gesture: false }
}

/** `value` without `unattended`, with `grant`. */
const granted = (value: unknown, grant: Grant): unknown => {
  if (!isRecord(value)) return value
  const { unattended: _unattended, ...rest } = value
  return { ...rest, grant }
}

/**
 * One saved session of version 1 as version 2 keeps it: its `session` and its `spec` lose
 * `unattended` and gain the same `grant`, read from both (`unattended` on either, the session's
 * origin, else its spec's).
 */
const savedV1toV2 = (saved: unknown): unknown => {
  if (!isRecord(saved)) return saved
  const session = isRecord(saved.session) ? saved.session : {}
  const spec = isRecord(saved.spec) ? saved.spec : {}
  const grant = legacySessionGrant({
    unattended: session.unattended === true || spec.unattended === true,
    origin: session.origin ?? spec.origin,
  })
  return { ...saved, session: granted(saved.session, grant), spec: granted(saved.spec, grant) }
}

/** `sessions.json`, 1 → 2. */
export const sessionsFileV1toV2 = (raw: unknown): unknown => {
  if (!isRecord(raw)) return raw
  const sessions = Array.isArray(raw.sessions) ? raw.sessions.map(savedV1toV2) : raw.sessions
  return { ...raw, version: 2, sessions }
}
