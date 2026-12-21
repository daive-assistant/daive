import { Context, type Stream } from "effect"
import type { Refused, SessionEdit } from "../contracts/index.ts"

/**
 * The code Claude wrote in the sessions this Daive holds, edit by edit (`SessionEdit`): the one
 * narrow read of a conversation a plugin may declare. Refused unless its manifest says
 * `"reads": ["sessionEdits"]`, which its settings show. It gives the code and at most 400
 * characters of the words that led to it, scrubbed; never the rest of what was said.
 */
export class SessionEdits extends Context.Service<
  SessionEdits,
  {
    /**
     * The edits of the session `session` that Claude made without error, as their results come:
     * those it made so far, then each one as it comes. Refused for a session Daive does not hold.
     */
    readonly watch: (session: string) => Stream.Stream<SessionEdit, Refused>
  }
>()("@daive/sdk/server/SessionEdits") {}
