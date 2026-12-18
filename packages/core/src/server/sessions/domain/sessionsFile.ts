import { PermissionRequest, Session, SessionSpec } from "@daive/sdk/contracts"
import { Schema } from "effect"
import { sessionsFileV1toV2 } from "./sessionMigrations.ts"

export const SESSIONS_FILE_NAME = "sessions.json"
export const SESSIONS_FILE_VERSION = 2

/**
 * A session as `sessions.json` keeps it: the session, what it was opened with, and the requests
 * parked for the person (durable waits), every known secret scrubbed out of them. The session is
 * kept without what the person queued nor its pending requests (`queued: []`, `pending: []`): a
 * restart drops them. A parked request still quotes what Claude asked to run, so the file is the
 * person's alone (`0600`). Neither its tasks nor what slows it down are kept (`delay: null`).
 */
export const SavedSession = Schema.Struct({
  session: Session,
  spec: SessionSpec,
  parked: Schema.Array(PermissionRequest),
  /**
   * How many tasks of its background restarts of Daive cut, which Claude Code no longer reports:
   * said again at each opening until my next message in it. Absent: none. No label is kept.
   */
  cut: Schema.optionalKey(Schema.Number),
  /**
   * The note Claude left for its wake-up (`sleep_until`), while it sleeps: Claude's own words, the
   * one text of a conversation the file keeps, gone once its wake-up message is sent.
   */
  sleepNote: Schema.optionalKey(Schema.String),
})
export type SavedSession = typeof SavedSession.Type

/** `sessions.json` v2: each session and its spec carry their `grant` (v1: `unattended`). */
export const SessionsFile = Schema.Struct({
  version: Schema.Literal(SESSIONS_FILE_VERSION),
  sessions: Schema.Array(SavedSession),
})
export type SessionsFile = typeof SessionsFile.Type

export const SESSIONS_FILE_SPEC = {
  schema: SessionsFile,
  version: SESSIONS_FILE_VERSION,
  migrations: { 1: sessionsFileV1toV2 },
  empty: { version: SESSIONS_FILE_VERSION, sessions: [] },
  mode: 0o600,
} as const
