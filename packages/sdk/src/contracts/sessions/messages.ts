import { defineMessages, type Formatters } from "../../i18n/index.ts"

/**
 * What the sessions context says to the person, namespace `core.sessions`: refusals, notices in a
 * conversation, the words of a session's state.
 */
export const SessionsMessages = defineMessages("core.sessions", {
  en: {
    unknown: (p: { id: string }) => `Daive does not hold the session ${p.id}.`,
    folderMissing: (p: { cwd: string }) => `The folder ${p.cwd} does not exist.`,
    worktreeWithoutWorkspace:
      "This session works in a worktree of no workspace: Claude Code would run the configuration its branch carries.",
    emptyMessage: "The message is empty.",
    /** A tool the person made (`SessionTools.registerMade`) that no session can be given. */
    toolNameInvalid: (p: { name: string }) =>
      `“${p.name}” cannot name a tool: lower case letters, digits and _, starting with a letter, 40 at most.`,
    toolNameTaken: (p: { name: string }) => `Another tool is already named ${p.name}.`,
    toolInputTwice: (p: { name: string }) => `Two inputs are named ${p.name}.`,
    dryRunMode: "This session is a dry run: its mode does not change.",
    subagentGone: (p: { key: string }) => `There is no agent ${p.key} for this session any more.`,
    subagentUnread: (p: { key: string }) => `Daive could not read what ${p.key} works on in time.`,
    /** A subagent an event let start alone, without a card: `label` and `event` are Texts. */
    subagentAlone: (p: { label: string; event: string }) =>
      `${p.label} started on its own: “${p.event}” lets it.`,
    /** My yes to an offer starting alone, on what I no longer see. */
    offerChanged: "What this offer starts changed while I looked at it: look at it again.",
    /** My yes to an offer of an agent Daive does not know. */
    offerUnknown: "Daive does not know the agent this event offers.",
    /** A task of a key of Daive that started without going through its card or a pass. */
    subagentUnstarted: (p: { label: string }) =>
      `Daive stopped ${p.label}: it started without going through Daive.`,
    tooManyProcesses: (p: { max: number }) =>
      `${p.max} sessions are already working at the same time: wait for one of them to finish.`,
    notAsked: "This request no longer waits for an answer.",
    answerOnCard: "This launch is answered on its card.",
    takeWhileWorking:
      "This session is still at work, asleep or has messages waiting: nothing is sent to it before its end.",
    takeGone: "The session to take up is gone: Claude Code keeps no conversation of it any more.",
    pastUnknown: (p: { id: string }) => `Claude Code does not know the session ${p.id}.`,
    pastHasNoFolder: "Claude Code no longer knows which folder this session worked in.",
    /** `reason`: what Claude Code said, scrubbed, as a literal. */
    transcriptUnreadable: (p: { reason: string }) =>
      `The conversation Claude Code keeps could not be read: ${p.reason}`,
    processExited: "The Claude Code process stopped before the end of its answer.",
    processClosed: "Claude Code did not stop in time: its process was closed.",
    queueDropped: (p: { count: number }, f: Formatters) =>
      f.plural(p.count, {
        one: `${p.count} queued message was not sent.`,
        other: `${p.count} queued messages were not sent.`,
      }),
    interruptedByRestart: "Daive restarted while this session was working.",
    parked:
      "Nobody answered in time: Claude stopped there. Answering the request resumes the session.",
    /** `until`: when the limit resets, epoch milliseconds: the turn resumes a minute later. */
    quotaPaused: (p: { until: number }, f: Formatters) =>
      `Claude's usage limit was reached. This turn resumes at ${f.time(p.until)}.`,
    /** Claude refused again after the announced time, or while the pause held. */
    quotaStillRefused: (p: { at: number; until: number }, f: Formatters) =>
      `Still refused at ${f.time(p.at)}. Resumes at ${f.time(p.until)}.`,
    notPaused: "This turn is not waiting for Claude's usage limit.",
    notAsleep: "This session is not asleep.",
    /** Right after a wake-up message, when its turn opened in my default mode, below the session's. */
    wokeInDefaultMode: "Claude woke up in my default mode, not in this session's own.",
    /** The notification `session.overslept`: `dueAt` is when it was due (epoch ms). */
    overslept: (p: { dueAt: number }, f: Formatters) =>
      `It was due at ${f.time(p.dueAt)}, while Daive was off or the machine slept. It did not wake up alone.`,
    /**
     * The notification `session.overslept` of a message sent "when" something happens that did
     * not happen by `dueAt` (epoch ms): it waits for me.
     */
    messageExpired: (p: { dueAt: number }, f: Formatters) =>
      `A message was waiting for something that did not happen by ${f.time(p.dueAt)}. It did not leave: send it or remove it.`,
    /** "Send when…" with a deadline already past, or more than `days` ahead. */
    sendWhenDeadline: (p: { days: number }) =>
      `The latest time must be in the future, and at most ${p.days} days ahead.`,
    /** The notification `quota.reached`: `until` is when the limit resets (epoch ms). */
    quotaReachedTitle: (p: { until: number }, f: Formatters) =>
      `Claude's usage limit is reached until ${f.time(p.until)}`,
    quotaReachedBody: (p: { count: number }, f: Formatters) =>
      f.plural(p.count, {
        one: `${p.count} turn resumes then.`,
        other: `${p.count} turns resume then.`,
      }),
    quotaResumed: "Claude's usage limit reset. The turn goes on.",
    quotaUnknownReset:
      "Claude Code did not say when the limit resets. Send a message to try again.",
    quotaGaveUp: (p: { tries: number }) =>
      `Claude's usage limit still refuses after ${p.tries} tries. Send a message to try again.`,
    resultUnreadable: "Claude declared a result Daive cannot read.",
    notQueued: "This message no longer waits: it was already sent or taken out.",
    queueChanged: "The queue changed. Nothing moved.",
    closeWhileWorking: "It is working: stop it first.",
    relocateWhileWorking: "It is working: wait for its turn to end to move it.",
    /** `reason`: what failed, scrubbed, as a literal. */
    relocateFailed: (p: { reason: string }) =>
      `The conversation could not follow the folder: ${p.reason}`,
    emptyCommand: "The command is empty.",
    commandRunning: "A command is already running in this session: stop it first.",
    commandNotRunning: "This command is no longer running.",
    notACommand: "This request is not about a command to run.",
    taskUnknown: "Daive does not know this task.",
    taskNoThread: "Claude Code keeps no thread of this task.",
    taskNotForeground: "Claude no longer waits on this.",
    taskNoBackground: "Background work is turned off in your Claude Code settings.",
    taskNotOpen: "This task ended with its process.",
    outputRefused: "Daive does not read this output file.",
    /** `error`: what Claude Code said, scrubbed, as a literal. */
    taskNotStopped: (p: { error: string }) => `Claude Code did not stop it: ${p.error}`,
    /** The line of a task's report: `label` is the task's, as a literal. */
    taskFinished: (p: { label: string }) => `${p.label} finished`,
    taskFailed: (p: { label: string }) => `${p.label} failed`,
    taskStopped: (p: { label: string }) => `${p.label} was stopped`,
    taskStoppedByMe: (p: { label: string }) => `I stopped ${p.label}`,
    tasksCutByRestart: (p: { count: number }, f: Formatters) =>
      f.plural(p.count, {
        one: "Daive restarted while a task ran in the background. Claude Code no longer reports it.",
        other: `Daive restarted while ${p.count} tasks ran in the background. Claude Code no longer reports them.`,
      }),
    /** A report of a task read back from a transcript, which no longer tells which task. */
    taskReportedPast: "A background task reported back.",
    causeMe: "Stopped by me",
    causeClosed: "Ended with Claude Code's process",
    causeParent: (p: { parent: string }) => `Ended with ${p.parent}`,
    causeRestart: "Cut when Claude Code restarted",
    causeLost: "Ended without a report from Claude Code",
    /** A subagent's call to the API failing again and again; `status`: the HTTP status. */
    taskRetrying: (p: { status: number; attempt: number; of: number }, f: Formatters) =>
      `Retrying (${p.status}), ${f.number(p.attempt)} of ${f.number(p.of)}`,
    taskRetryingPlain: (p: { attempt: number; of: number }, f: Formatters) =>
      `Retrying, ${f.number(p.attempt)} of ${f.number(p.of)}`,
    /** `before`, `after`: the tokens of the conversation before and after Claude Code made room. */
    compacted: (p: { before: number; after: number }, f: Formatters) =>
      `Made room in the conversation: ${f.number(p.before, { notation: "compact" })} tokens became ${f.number(p.after, { notation: "compact" })}`,
    compactedPlain: "Made room in the conversation.",
    /** `error`: what Claude Code said, scrubbed, as a literal. */
    compactFailed: (p: { error: string }) =>
      `Claude Code could not make room in the conversation: ${p.error}`,
    waiting: "waits for my answer",
    waitingApproval: (p: { tool: string }) => `waits for my approval (${p.tool})`,
    waitingPlan: "waits for my review of the plan",
    finished: "finished",
    failed: "failed",
  },
})
