import { Context, type Effect } from "effect"
import type { Refused, SessionTurn } from "../contracts/index.ts"

/**
 * What was said in the sessions this Daive holds (`SessionTurn`): the widest read of a conversation
 * a plugin may declare. Refused unless its manifest says `"reads": ["conversations"]`, which its
 * settings show. It gives my messages and what Claude said, scrubbed and cut; never what a tool was
 * called with, never what it answered, never what Claude thought.
 */
export class SessionTexts extends Context.Service<
  SessionTexts,
  {
    /**
     * What was said in the session `session` up to now, in order; none for one that has not
     * started. A session that was closed can still be read for 5 minutes, so that whoever follows
     * the sessions has the time to: a run closes its own as soon as it ends. Refused after that, and
     * for a session Daive never held.
     */
    readonly read: (session: string) => Effect.Effect<ReadonlyArray<SessionTurn>, Refused>
  }
>()("@daive/sdk/server/SessionTexts") {}
