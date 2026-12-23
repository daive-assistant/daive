/**
 * The runs context: one record for every launch, the queue and its gate (`Gate`), the one start
 * path (`Launcher`), the logs, what is kept of the runs, and the core's own action kind, `session`. It tells the person through a
 * port (`RunNotices`), reads the plugins' stores through another (`RunStoreReads`) and opens and
 * follows its sessions through a third (`LinkedSessions`); its gate learns Claude's limits through a
 * fourth (`ClaudeLimit`); its bodies wait for a time through a fifth (`RunClock`); its launcher asks
 * whether a rule's yes still holds through a sixth (`AloneStill`), all filled by the app.
 */
import { Layer } from "effect"
import { CheckApprovals } from "./application/CheckApprovals.ts"
import { CheckFiles } from "./application/CheckFiles.ts"
import { Checks } from "./application/Checks.ts"
import { ChildSessionsLive } from "./application/ChildSessions.ts"
import { Gate } from "./application/Gate.ts"
import { Launcher } from "./application/Launcher.ts"
import { RunLog } from "./application/RunLog.ts"
import { RunReceipts } from "./application/RunReceipts.ts"
import { RunReportsLive } from "./application/RunReports.ts"
import { RunRetention } from "./application/RunRetention.ts"
import { RunSteps } from "./application/RunSteps.ts"
import { RunStore } from "./application/RunStore.ts"
import { Runs } from "./application/Runs.ts"
import { SessionActionKindLive } from "./application/SessionActionKind.ts"
import { SessionLaunches } from "./application/SessionLaunches.ts"
import { SessionRunToolsLive } from "./application/SessionRunTools.ts"
import { ToolLaunches } from "./application/ToolLaunches.ts"

export { SilentRunNotices } from "./adapters/SilentRunNotices.ts"
export {
  CHECK_APPROVALS_FILE,
  CHECK_APPROVALS_SPEC,
  CheckApprovals,
} from "./application/CheckApprovals.ts"
export { CHECK_FILE_SPEC, CheckFiles, checkFileOf } from "./application/CheckFiles.ts"
export { Checks } from "./application/Checks.ts"
export { GATE_EVERY, Gate, READY_WITHIN_MS } from "./application/Gate.ts"
export {
  Launcher,
  REATTACH_WAIT,
  REPLAN_AFTER_MS,
  type RuleFiring,
  RunBody,
  type RunBodyContext,
  ruleRunIdOf,
  type SessionBounds,
} from "./application/Launcher.ts"
export { LOG_CAP, LOG_CUT_MARK, NOTES_ROOM, RunLog } from "./application/RunLog.ts"
export { RunReceipts, type RunSeen } from "./application/RunReceipts.ts"
export { REPORT_AFTER, RunReportsLive } from "./application/RunReports.ts"
export { PURGE_EVERY, RunRetention } from "./application/RunRetention.ts"
export { RunSteps, STEPS_SUFFIX } from "./application/RunSteps.ts"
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
export { type Launched, SessionLaunches } from "./application/SessionLaunches.ts"
export { TOOL_RUN_SECONDS, ToolLaunches } from "./application/ToolLaunches.ts"
export { fitData } from "./domain/eventData.ts"
export { gateStateOf } from "./domain/gate.ts"
export {
  ancestorsOf,
  grantOf,
  type LaunchOrigin,
  openingMode,
  refusedBelow,
  startedAlone,
} from "./domain/grants.ts"
export { englishReader, LAUNCH_TEXTS, needsEnglish } from "./domain/launchTexts.ts"
export { endNoticeOf, noticeOf, RUN_NOTICE_KINDS, runNoticeKey } from "./domain/notices.ts"
export { chainOf, runEventsOf } from "./domain/runEvents.ts"
export { INDEX_LIMIT, summaryOf, triggerKeyOf } from "./domain/runRecord.ts"
export { foundActions } from "./domain/sessionRuns.ts"
export { RUN_ATTRIBUTE, RUN_SPAN } from "./domain/spans.ts"
export { AloneStill } from "./ports/AloneStill.ts"
export { ClaudeLimit } from "./ports/ClaudeLimit.ts"
export { LaunchAlone } from "./ports/LaunchAlone.ts"
export { LinkedSessions } from "./ports/LinkedSessions.ts"
export { RunClock } from "./ports/RunClock.ts"
export { RunNotices } from "./ports/RunNotices.ts"
export { RunStoreReads } from "./ports/RunStoreReads.ts"
export { QueueHandlers, RunHandlers } from "./rpc/handlers.ts"

/**
 * Every service of the context (the checks of its runs, `Checks`, run through `ShellCommands`), with the core's `session` action kind registered, the core's tools of the sessions I opened (`SessionRunToolsLive`) and what the runs owe those sessions (`RunReportsLive`). Needs the
 * `RunNotices`, `RunStoreReads`, `LinkedSessions`, `ClaudeLimit`, `RunClock` and `AloneStill` ports (given by the app from
 * the notifications, the store and the sessions),
 * the catalog (`Catalog`, `Links`, `Operations`, `Planner`), `LinkedSessions`, `Workspaces`, `GitReads`,
 * `Preferences`, `Events`, `Home`, `Redactor`, `ShellCommands` and the file system.
 */
export const RunsLive = Layer.mergeAll(SessionRunToolsLive, RunReportsLive).pipe(
  Layer.provideMerge(
    Layer.mergeAll(
      Runs.layer,
      Gate.layer,
      RunRetention.layer,
      ChildSessionsLive,
      SessionActionKindLive,
      SessionLaunches.layer,
      ToolLaunches.layer,
    ).pipe(
      Layer.provideMerge(Launcher.layer),
      Layer.provideMerge(Checks.layer),
      Layer.provideMerge(
        Layer.mergeAll(
          RunStore.layer,
          RunLog.layer,
          RunSteps.layer,
          RunReceipts.layer,
          CheckFiles.layer,
          CheckApprovals.layer,
        ),
      ),
    ),
  ),
)
