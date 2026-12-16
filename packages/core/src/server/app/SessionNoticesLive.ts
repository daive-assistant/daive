import {
  CORE_SOURCE,
  literal,
  NewNotification,
  type PermissionRequest,
  requestWaitOf,
  SessionsMessages,
  type Text,
} from "@daive/sdk/contracts"
import { Effect, Layer } from "effect"
import { NotificationCenter, sessionNoticeKey, sessionNoticeKind } from "../notifications/index.ts"
import { type SessionNoticeKind, SessionNotices } from "../sessions/index.ts"

/** What the notice says of the session: what it waits for, or how its turn ended. */
const bodyOf = (kind: SessionNoticeKind, request?: PermissionRequest): Text => {
  const wait = kind === "waiting" && request !== undefined ? requestWaitOf(request) : null
  if (wait?._tag === "permission") {
    return SessionsMessages.text("waitingApproval", { tool: wait.tool })
  }
  return wait?._tag === "plan" ? SessionsMessages.text("waitingPlan") : SessionsMessages.text(kind)
}

/** The page of the session, on the card of `request` when the notice is about one. */
const hrefOf = (session: string, request?: PermissionRequest): string =>
  request === undefined
    ? `/sessions/${session}`
    : `/sessions/${session}?request=${encodeURIComponent(request.id)}`

/**
 * The `SessionNotices` that reaches the person: each notice is a notification of the core
 * (`session.waiting`, `session.finished`, `session.failed`), one per session, its latest state
 * in place of the one before. The app wires it: sessions know nothing of notifications. A kind the
 * person muted is not shown, as for any notification.
 */
export const SessionNoticesLive = Layer.effect(
  SessionNotices,
  Effect.gen(function* () {
    const center = yield* NotificationCenter
    return SessionNotices.of({
      notify: Effect.fn("app.SessionNotices.notify")(function* (session, kind, level, request) {
        yield* center
          .notify(
            CORE_SOURCE,
            new NewNotification({
              kind: sessionNoticeKind(kind),
              title: literal(session.title),
              body: bodyOf(kind, request),
              level,
              href: hrefOf(session.id, request),
              key: sessionNoticeKey(session.id),
            }),
          )
          .pipe(
            // A notice refused never stops a session: the refusal is logged.
            Effect.catchTag("Refused", (refused) =>
              Effect.logWarning("A session notice was refused", refused.message),
            ),
          )
      }),
    })
  }),
)
