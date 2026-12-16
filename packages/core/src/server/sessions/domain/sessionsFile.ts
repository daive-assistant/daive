import { PermissionRequest, Session, SessionSpec } from "@daive/sdk/contracts"
import { Schema } from "effect"

export const SESSIONS_FILE_NAME = "sessions.json"
export const SESSIONS_FILE_VERSION = 1

/**
 * A session as `sessions.json` keeps it: the session, what it was opened with, and the requests
 * parked for the person (durable waits), every known secret scrubbed out of them. The session is
 * kept without what the person queued nor its pending requests (`queued: []`, `pending: []`): a
 * restart drops them. A parked request still quotes what Claude asked to run, so the file is the
 * person's alone (`0600`).
 */
export const SavedSession = Schema.Struct({
  session: Session,
  spec: SessionSpec,
  parked: Schema.Array(PermissionRequest),
})
export type SavedSession = typeof SavedSession.Type

/** `sessions.json` v1. */
export const SessionsFile = Schema.Struct({
  version: Schema.Literal(SESSIONS_FILE_VERSION),
  sessions: Schema.Array(SavedSession),
})
export type SessionsFile = typeof SessionsFile.Type

export const SESSIONS_FILE_SPEC = {
  schema: SessionsFile,
  version: SESSIONS_FILE_VERSION,
  empty: { version: SESSIONS_FILE_VERSION, sessions: [] },
  mode: 0o600,
} as const
