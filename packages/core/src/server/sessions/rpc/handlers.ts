import { SessionRpcs } from "@daive/sdk/contracts"
import { Effect } from "effect"
import { Workspaces } from "../../workspaces/index.ts"
import { Glimpses } from "../application/Glimpses.ts"
import { HeldSessions } from "../application/HeldSessions.ts"
import { OfferApprovals } from "../application/OfferApprovals.ts"
import { PathCompletions } from "../application/PathCompletions.ts"
import { PausedTurns } from "../application/PausedTurns.ts"
import { Quota } from "../application/Quota.ts"
import { ReceiptChecks } from "../application/ReceiptChecks.ts"
import { SessionCommands } from "../application/SessionCommands.ts"
import { createInWorkspace } from "../application/SessionsLive.ts"
import { SessionTasks } from "../application/SessionTasks.ts"
import { QuotaSpend } from "../ports/QuotaSpend.ts"
import { SessionSubagents } from "../ports/SessionSubagents.ts"

/**
 * `SessionRpcs`: each handler hands over to `Sessions`, the quota's to `Quota` (with what Daive
 * spent, `QuotaSpend`), the paths of `@`
 * to `PathCompletions`, the commands I run myself to `SessionCommands`, "Try now" to `PausedTurns`, the tasks to
 * `SessionTasks`, the subagents a session is offered to `SessionSubagents`, my yeses to an offer
 * starting alone to `OfferApprovals`, the last things each session did to `Glimpses`.
 */
export const SessionHandlers = SessionRpcs.toLayer(
  Effect.gen(function* () {
    const sessions = yield* HeldSessions
    const workspaces = yield* Workspaces
    const quota = yield* Quota
    const spend = yield* QuotaSpend
    const paths = yield* PathCompletions
    const receiptChecks = yield* ReceiptChecks
    const commands = yield* SessionCommands
    const pauses = yield* PausedTurns
    const tasks = yield* SessionTasks
    const subagents = yield* SessionSubagents
    const offers = yield* OfferApprovals
    const glimpses = yield* Glimpses
    return SessionRpcs.of({
      WatchSessions: () => sessions.changes,
      WatchGlimpses: () => glimpses.watch,
      CreateSession: ({ workspace, title }) =>
        createInWorkspace(workspace, title).pipe(
          Effect.provideService(HeldSessions, sessions),
          Effect.provideService(Workspaces, workspaces),
        ),
      SendToSession: ({ id, text, when }) =>
        when === undefined ? sessions.sendMine(id, text) : sessions.sendWhen(id, text, when),
      WatchSession: ({ id }) => sessions.watch(id),
      AnswerPermission: ({ id, requestId, decision }) => sessions.answer(id, requestId, decision),
      RetryPausedTurn: ({ id }) => pauses.retry(id),
      WakeSession: ({ id }) => sessions.wakeNow(id),
      CancelSleep: ({ id }) => sessions.cancelSleep(id),
      InterruptSession: ({ id }) => sessions.interrupt(id),
      RemoveSession: ({ id }) => sessions.remove(id),
      ListPastSessions: ({ limit }) => sessions.past(limit),
      ListSessionSubagents: ({ id }) =>
        Effect.flatMap(sessions.opened(id), ({ session, spec, shadowed }) =>
          Effect.map(subagents.offered(session, spec), (all) =>
            all.map(({ look: _look, ...info }) => ({
              ...info,
              shadowed: shadowed.has(info.key),
            })),
          ),
        ),
      ListOfferStandings: ({ listener, listens }) =>
        Effect.forEach(listens, (listen) => offers.standing(listener, listen)),
      AllowOfferAlone: ({ listener, listen, seen }) => offers.allow(listener, listen, seen),
      AskOfferFirst: ({ listener, id }) => offers.askFirst(listener, id),
      ResumeSession: ({ id }) => sessions.resume(id),
      WatchSessionDraft: ({ id }) => sessions.drafts(id),
      WatchSessionSlashCommands: ({ id }) => sessions.slashCommands(id),
      SetSessionOptions: ({ id, options }) => sessions.setOptions(id, options),
      EditQueuedMessage: ({ id, message, text }) => sessions.editQueued(id, message, text),
      RemoveQueuedMessage: ({ id, message }) => sessions.removeQueued(id, message),
      ReleaseQueue: ({ id, start }) => sessions.releaseQueue(id, start),
      MoveQueuedMessage: ({ id, message, to }) => sessions.moveQueued(id, message, to),
      SendQueuedNow: ({ id, message }) => sessions.sendQueuedNow(id, message),
      CloseSession: ({ id, worktree }) => sessions.close(id, worktree),
      WatchQuota: () => quota.view(spend.recent),
      ListSessionPaths: ({ id, query }) => paths.list(id, query),
      ListReceiptChecks: ({ id }) =>
        Effect.flatMap(sessions.get(id), ({ cwd }) => receiptChecks.of(cwd)),
      RunCommand: ({ id, command, request }) => commands.run(id, command, request ?? null),
      StopCommand: ({ id, run }) => commands.stop(id, run),
      WatchSessionCommand: ({ id }) => commands.watch(id),
      WatchSessionTasks: ({ id }) => tasks.watch(id),
      WatchSessionTask: ({ id, task }) => tasks.thread(id, task),
      ReadSessionTaskOutput: ({ id, task }) => tasks.output(id, task),
      StopSessionTask: ({ id, task }) => tasks.stop(id, task),
      BackgroundSessionTask: ({ id, toolUse }) => tasks.background(id, toolUse),
    })
  }),
)
