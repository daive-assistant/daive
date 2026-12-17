/**
 * The runs context: one record for every launch, the one start path (`Launcher`), the logs, what
 * is kept of the runs, and the core's own action kind, `session`. Sessions are opened through the
 * `Sessions` service alone. It tells the person through a port (`RunNotices`) and reads the
 * plugins' stores through another (`RunStoreReads`), both filled by the app.
 */
import { Layer } from "effect"
import { ChildSessionsLive } from "./application/ChildSessions.ts"
import { Launcher } from "./application/Launcher.ts"
import { RunLog } from "./application/RunLog.ts"
import { RunRetention } from "./application/RunRetention.ts"
import { RunStore } from "./application/RunStore.ts"
import { Runs } from "./application/Runs.ts"
import { SessionActionKindLive } from "./application/SessionActionKind.ts"

export { SilentRunNotices } from "./adapters/SilentRunNotices.ts"
export {
  Launcher,
  ofTreeLauncher,
  REATTACH_WAIT,
  type RuleFiring,
  RunBody,
  type RunBodyContext,
  type SessionBounds,
} from "./application/Launcher.ts"
export { LOG_CAP, LOG_CUT_MARK, NOTES_ROOM, RunLog } from "./application/RunLog.ts"
export { PURGE_EVERY, RunRetention } from "./application/RunRetention.ts"
export { RUNS_FOLDER, RUNS_INDEX_FILE, RunStore } from "./application/RunStore.ts"
export { Runs } from "./application/Runs.ts"
export { RUNS_FOLLOWED, runsFacetOf } from "./application/runsFacet.ts"
export {
  CLAUDE_CODE_MODEL,
  SESSION_DEFINITIONS,
  SESSION_EDITOR,
  SESSION_KIND,
  SessionActionKindLive,
  sessionActionKind,
  sessionDefinitions,
} from "./application/SessionActionKind.ts"
export { fitData } from "./domain/eventData.ts"
export { noticeOf, RUN_NOTICE_KINDS, runNoticeKey } from "./domain/notices.ts"
export { chainOf, runEventsOf } from "./domain/runEvents.ts"
export { INDEX_LIMIT, isLaunchedAlone, modeAtMost, triggerKeyOf } from "./domain/runRecord.ts"
export { RUN_ATTRIBUTE, RUN_SPAN } from "./domain/spans.ts"
export { RunNotices } from "./ports/RunNotices.ts"
export { RunStoreReads } from "./ports/RunStoreReads.ts"
export { RunHandlers } from "./rpc/handlers.ts"

/**
 * Every service of the context, with the core's `session` action kind registered. Needs the
 * `RunNotices` and `RunStoreReads` ports (given by the app from the notifications and the store),
 * the catalog (`Catalog`, `Links`, `Operations`, `Planner`), the SDK's `Sessions`, `Workspaces`,
 * `Preferences`, `Events`, `Home`, `Redactor` and the file system.
 */
export const RunsLive = Layer.mergeAll(
  Runs.layer,
  RunRetention.layer,
  ChildSessionsLive,
  SessionActionKindLive,
).pipe(
  Layer.provideMerge(Launcher.layer),
  Layer.provideMerge(Layer.mergeAll(RunStore.layer, RunLog.layer)),
)
