import { Schema } from "effect"
import { SessionEntry } from "./Session.ts"

/**
 * What a subagent of a session did, as Claude Code keeps it beside the transcript
 * (`WatchSessionTask`): its last `SESSION_TASK_LIMITS.thread` entries, each `rebuilt`. Its first
 * `UserMessage` is what **Claude** asked the subagent, never a message of mine.
 *
 * `entries` replaces everything from the absolute index `from` on: the first of a stream starts at
 * `earlier`, each next one at the first entry that changed. `earlier` is how many entries came
 * before the first one kept, which are never sent.
 */
export const SessionTaskThread = Schema.Struct({
  from: Schema.Number,
  earlier: Schema.Number,
  entries: Schema.Array(SessionEntry),
})
export type SessionTaskThread = typeof SessionTaskThread.Type
