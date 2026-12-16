import {
  DEFAULT_PERMISSION_MODE,
  PermissionRequest,
  SESSION_DEFAULTS,
  Session,
  SessionSpec,
} from "@daive/sdk/contracts"
import { Predicate, Schema } from "effect"

export const SESSIONS_FILE_NAME = "sessions.json"
export const SESSIONS_FILE_VERSION = 2

/**
 * A session as `sessions.json` keeps it: the session, what it was opened with, and the requests
 * parked for the person (durable waits). The session is kept without what the person queued
 * nor its pending requests (`queued: []`, `pending: []`): a restart drops them, and the file
 * holds no text of the person.
 */
export const SavedSession = Schema.Struct({
  session: Session,
  spec: SessionSpec,
  parked: Schema.Array(PermissionRequest),
})
export type SavedSession = typeof SavedSession.Type

/** `sessions.json` v2. */
export const SessionsFile = Schema.Struct({
  version: Schema.Literal(SESSIONS_FILE_VERSION),
  sessions: Schema.Array(SavedSession),
})
export type SessionsFile = typeof SessionsFile.Type

/** What a v1 session lacks, and the permission mode it had by default. */
const V2_SESSION_FIELDS: Readonly<Record<string, unknown>> = {
  ...SESSION_DEFAULTS,
  permissionMode: DEFAULT_PERMISSION_MODE,
}

/**
 * v1 → v2, on raw JSON: each session gains the fields the contracts added
 * (`effort`, `run`, `workspace: null`, `worktree: null`, `result`, `readOutside`, `queued`) where it
 * lacks them, no pending request (a restart cut them), and `parked: []`.
 */
export const sessionsV1ToV2 = (raw: unknown): unknown => {
  if (!Predicate.isObject(raw)) return raw
  const sessions = "sessions" in raw ? raw.sessions : []
  return {
    ...raw,
    version: 2,
    sessions: Array.isArray(sessions)
      ? sessions.map((saved: unknown) => {
          if (!Predicate.isObject(saved)) return saved
          const session = "session" in saved ? saved.session : undefined
          return {
            ...saved,
            session: Predicate.isObject(session)
              ? { ...V2_SESSION_FIELDS, ...session, pending: [] }
              : session,
            parked: [],
          }
        })
      : sessions,
  }
}

export const SESSIONS_FILE_SPEC = {
  schema: SessionsFile,
  version: SESSIONS_FILE_VERSION,
  migrations: { 1: sessionsV1ToV2 },
  empty: { version: SESSIONS_FILE_VERSION, sessions: [] },
} as const
