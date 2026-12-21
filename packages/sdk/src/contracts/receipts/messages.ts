import { defineMessages, type Formatters } from "../../i18n/index.ts"

/**
 * What a receipt says, namespace `core.receipts`: the flag of a conversation, the line under an
 * answer and its details.
 */
export const ReceiptsMessages = defineMessages("core.receipts", {
  en: {
    stale: "Edited after the last check",
    staleAfterTest: "Edited after the last test run",
    staleAfterBuild: "Edited after the last build",
    staleAfterTypecheck: "Edited after the last type check",
    failed: "A check failed",
    fresh: "Checked after the last edit",
    passed: "Check passed",
    unchecked: "No check seen",
    unclear: "Check outcome unclear",
    reasonPiped:
      "Its output went through a pipe, or another command followed: the exit code is not the check's.",
    reasonNoCode: "It ended on an error without an exit code.",
    reasonOverlapped: "Claude worked while it ran.",
    reasonBackground: "It runs in the background.",
    reasonSubagent: "A subagent worked after it: its edits are not seen here.",
    /** Beside the flag, when Claude's last text says tests pass and no passing check backs it. */
    claimTestsPass: "Says tests pass",
    claimUnbacked: "no passing check seen after the last edit",
    whatHappened: "What happened",
    edited: (p: { count: number }) => `Edited · ${p.count}`,
    ran: (p: { count: number }) => `Ran · ${p.count}`,
    ranFailed: (p: { count: number; failed: number }) => `Ran · ${p.count}, ${p.failed} failed`,
    more: (p: { count: number }) => `+${p.count} more`,
    docs: "docs",
    outside: "outside the folder",
    byMe: "by me",
    exit: (p: { code: number }) => `exit ${p.code}`,
    notRun: "not run",
    stopped: "stopped",
    passedWord: "passed",
    failedWord: "failed",
    unclearWord: "outcome unclear",
    kindTest: "test",
    kindTypecheck: "type check",
    kindLint: "lint",
    kindBuild: "build",
    notSeen: "Not seen: edits made by commands, checks run outside this session.",
    files: (p: { count: number }, f: Formatters) =>
      f.plural(p.count, { one: "1 file", other: `${p.count} files` }),
    commands: (p: { count: number }, f: Formatters) =>
      f.plural(p.count, { one: "1 command", other: `${p.count} commands` }),
    commandsFailed: (p: { count: number; failed: number }, f: Formatters) =>
      f.plural(p.count, {
        one: `1 command, ${p.failed} failed`,
        other: `${p.count} commands, ${p.failed} failed`,
      }),
    edits: (p: { count: number }, f: Formatters) =>
      f.plural(p.count, { one: "1 edit", other: `${p.count} edits` }),
    /** `kind` and `outcome`: words of this catalog. */
    checkPart: (p: { kind: string; outcome: string }) => `${p.kind} ${p.outcome}`,
    checkPartAt: (p: { kind: string; outcome: string; at: number }, f: Formatters) =>
      `${p.kind} ${p.outcome} ${f.time(p.at)}`,
    /** `outcome`: a word of this catalog. */
    staleDetail: (p: { file: string; others: number; command: string; outcome: string }) =>
      `${p.others === 0 ? p.file : `${p.file} and ${p.others} more`} changed after ${p.command} ${p.outcome}.`,
    staleDetailAt: (
      p: { file: string; others: number; command: string; outcome: string; at: number },
      f: Formatters,
    ) =>
      `${p.others === 0 ? p.file : `${p.file} and ${p.others} more`} changed after ${p.command} ${p.outcome} at ${f.time(p.at)}.`,
    /** `command`: what the check runs again, plain text. */
    rerun: (p: { command: string }) => `Run ${p.command}`,
    rerunShort: "Run",
    rerunHint: "In my shell, in this session's folder. Claude gets the output.",
    rerunWorking: "Claude is working: wait for its answer.",
    rerunBusy: "A command already runs here.",
    shortcutRerun: "Run the check of the last answer again",
    at: (p: { at: number }, f: Formatters) => f.time(p.at),
    open: "Show what happened",
    close: "Hide what happened",
    showCall: "Show it in the conversation",
    shortcutToggle: "Show or hide what the last answer did",
    /** The card of a run that ended, beside what Claude declared: what Daive saw its sessions do. */
    seenTitle: "Seen by Daive",
    /** `kind` and `outcome`: words of this catalog; `file`: a path of the folder, plain text. */
    seenStaleDetail: (p: { file: string; others: number; kind: string; outcome: string }) =>
      `${p.others === 0 ? p.file : `${p.file} and ${p.others} more`} changed after a ${p.kind} ${p.outcome}.`,
    seenStaleDetailAt: (
      p: { file: string; others: number; kind: string; outcome: string; at: number },
      f: Formatters,
    ) =>
      `${p.others === 0 ? p.file : `${p.file} and ${p.others} more`} changed after a ${p.kind} ${p.outcome} at ${f.time(p.at)}.`,
    sinceRunBegan: (p: { count: number }, f: Formatters) =>
      f.plural(p.count, {
        one: "1 file since the run began",
        other: `${f.number(p.count)} files since the run began`,
      }),
    lineCounts: (p: { additions: number; deletions: number }, f: Formatters) =>
      `+${f.number(p.additions)} −${f.number(p.deletions)}`,
    sinceRunBeganHint: "By anyone in this folder, pulled commits included.",
    newFilesHint: (p: { count: number }, f: Formatters) =>
      f.plural(p.count, {
        one: "1 new file, its lines not counted.",
        other: `${f.number(p.count)} new files, their lines not counted.`,
      }),
    editedBySessions: (p: { count: number }, f: Formatters) =>
      f.plural(p.count, {
        one: "1 file edited by its sessions",
        other: `${f.number(p.count)} files edited by its sessions`,
      }),
    /** The mark of a row, a tile, a run: short, for the two signals that ask me something. */
    markStale: "Edited after check",
    markFailed: "Check failed",
    /** `file`: a path of the folder, plain text; `others`: how many more changed after. */
    markStaleDetail: (p: { file: string; others: number }, f: Formatters) =>
      p.others === 0
        ? `${p.file} changed after the last check.`
        : f.plural(p.others, {
            one: `${p.file} and 1 more changed after the last check.`,
            other: `${p.file} and ${p.others} more changed after the last check.`,
          }),
  },
})
