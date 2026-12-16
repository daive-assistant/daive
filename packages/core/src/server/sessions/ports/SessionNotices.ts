import type { PermissionRequest, Session } from "@daive/sdk/contracts"
import { Context, type Effect } from "effect"

/** What a notice about a session says: it waits for the person, its turn ended, or it failed. */
export type SessionNoticeKind = "waiting" | "finished" | "failed"

/** How much a notice asks of the person. */
export type SessionNoticeLevel = "attention" | "success" | "error"

/**
 * The port through which sessions tell the person what happened to one of them: the latest state
 * of a session, one notice per session (`session.<kind>`), naming it by its title, never by what
 * someone wrote. One about a request points at its card. Notifications arrive in milestone 2; until
 * then the adapter is `SilentNotices`, which tells nobody.
 */
export class SessionNotices extends Context.Service<
  SessionNotices,
  {
    /**
     * Tells the person about `session`: it waits (on `request` when there is one), its turn
     * finished, or it failed. Never fails: a notice refused never stops a session.
     */
    readonly notify: (
      session: Session,
      kind: SessionNoticeKind,
      level: SessionNoticeLevel,
      request?: PermissionRequest,
    ) => Effect.Effect<void>
  }
>()("@daive/core/server/sessions/SessionNotices") {}
