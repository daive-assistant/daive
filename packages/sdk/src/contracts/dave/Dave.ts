import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { CORE_SOURCE } from "../notifications/Notification.ts"
import type { SessionOrigin } from "../sessions/Session.ts"
import { Refused } from "../values/Refused.ts"

/** What `SessionOrigin.kind` says of Dave's session. */
export const DAVE_SESSION_KIND = "dave"

/**
 * Whether `session` is Dave: the one conversation, beside every page, that changes my Daive with me
 * (my agents, my workflows, my pages, my settings). The core alone opens it, and holds one.
 */
export const isDave = (session: { readonly origin?: SessionOrigin | null }): boolean =>
  session.origin?.plugin === CORE_SOURCE && session.origin.kind === DAVE_SESSION_KIND

/** The page of Daive I look at, as its header says it. */
export const DavePage = Schema.Struct({
  /** Its address, `/runs`. */
  path: Schema.String.check(Schema.isMaxLength(2_000)),
  title: Schema.String.check(Schema.isMaxLength(500)),
})
export type DavePage = typeof DavePage.Type

/** Dave's conversation. The session is then followed and answered like any other. */
export class DaveRpcs extends RpcGroup.make(
  /**
   * The conversation held, else a new one; with `fresh`, always a new one: the one before is no
   * longer held (it stays in my past sessions). Refused while that one works.
   */
  Rpc.make("OpenDave", {
    payload: { fresh: Schema.optionalKey(Schema.Boolean) },
    success: Schema.Struct({ session: Schema.String }),
    error: Refused,
  }),
  /** The page I look at now: what "this agent" means to Dave. Kept in memory, the latest alone. */
  Rpc.make("ShowDavePage", { payload: DavePage }),
) {}
