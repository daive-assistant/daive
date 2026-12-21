import { defineMessages, type Formatters } from "../../i18n/index.ts"

/**
 * What the checks of a run say, namespace `core.checks`: the save-time issues of an action's
 * `checks`, why a run was not checked, the card that asks before its commands run, the error of a
 * run its checks failed, the words of the card « Checked by Daive » (its states, how a command
 * ended, its rounds), the compact mark of a run's line, and the launch dialog's line.
 */
export const ChecksMessages = defineMessages("core.checks", {
  en: {
    "issue.none": "Add a check, or remove the checks.",
    "issue.tooMany": "Five checks at most.",
    "issue.nameInvalid": "A name is lower case letters, digits and dashes.",
    "issue.nameDuplicate": (p: { name: string }) => `Two checks are named ${p.name}.`,
    "issue.runEmpty": "Write a command.",
    "issue.runTooLong": (p: { n: number }) => `A command is ${p.n} characters at most.`,
    "issue.timeoutInvalid": "Between 1 second and 30 minutes.",
    /** The error of a run its checks failed. */
    runFailed: (p: { names: string }) => `Checks failed: ${p.names}.`,
    "why.byMe": "I skipped them.",
    "why.declaredFailed": "Claude declared it failed.",
    "why.dryRun": "A dry run changes nothing to check.",
    "card.outside":
      "Run these checks? This run read text written by others, and the checks run the code Claude wrote after it.",
    "card.unapproved": "Run these checks? I never approved them for this workspace.",
    "card.allow": "Run the checks",
    "card.deny": "Skip the checks",
    title: "Checked by Daive",
    declared: "Declared by Claude",
    declaredHint: "What Claude says. Daive checks it beside.",
    "state.checking": (p: { name: string; elapsed: string }) =>
      `Checking · ${p.name} · ${p.elapsed}`,
    "state.starting": "Checking",
    "state.waiting": "Checks wait for me",
    "state.repairing": (p: { names: string }) => `Claude is repairing · ${p.names}`,
    "state.passed": "Checks passed",
    "state.repaired": "Passed after one repair",
    "state.flaky": "Passed on a second try · flaky",
    "state.unsettled": (p: { files: string }) => `Passed, but files changed meanwhile: ${p.files}`,
    "state.failed": "Checks failed",
    "state.failedAfterRepair": "Checks failed · after one repair",
    "state.skipped": (p: { why: string }) => `Not checked · ${p.why}`,
    "state.stopped": "Checks stopped",
    round: (p: { n: number; at: string }) => `Round ${p.n} · ${p.at}`,
    "repair.asked": (p: { names: string }) => `Repair · Claude got what ${p.names} printed`,
    "repair.failed": (p: { reason: string }) => `Claude could not finish the repair: ${p.reason}`,
    "repair.session": "Session",
    "repair.changedNothing": "The repair changed no file.",
    "repair.changedTest": (p: { files: string }) => `The repair changed a test: ${p.files}.`,
    "repair.changedAlso": (p: { files: string }) => `Also ${p.files}.`,
    /** A sentence, then another that adds to it. */
    andAlso: (p: { first: string; also: string }) => `${p.first} ${p.also}`,
    "repair.changed": (p: { files: string }) => `The repair changed ${p.files}.`,
    /** Files named, then how many more. */
    andMore: (p: { files: string; more: number }) => `${p.files} and ${p.more} more`,
    "moved.files": (p: { files: string }) => `Files changed while it ran: ${p.files}.`,
    secondTry: "Its second try, on the same files:",
    firstTry: "Its first try:",
    "fresh.same": "Still the files it checked",
    "fresh.changed": (p: { count: number; files: string }, f: Formatters) =>
      `${f.plural(p.count, { one: "1 file", other: `${p.count} files` })} changed since: ${p.files}`,
    "fresh.tooMany": "Too many files changed to tell.",
    "fresh.notGit": "Not a git folder: Daive cannot tell.",
    "fresh.gone": "The folder is gone.",
    "fresh.unknown": "Daive could not read the folder to tell.",
    "end.exit": (p: { code: number }) => `exit ${p.code}`,
    "end.timedOut": (p: { minutes: string }) => `Stopped after ${p.minutes} min`,
    "end.notFound": "Command not found",
    "end.notStarted": (p: { reason: string }) => `Could not start: ${p.reason}`,
    "end.running": "Running",
    "end.waits": "Waits its turn",
    printedNothing: "It printed nothing.",
    stdout: "Output",
    stderr: "Errors",
    loadFailed: "The checks could not be read.",
    tryAgain: "Try again",
    checkAgain: "Check again",
    checkAgainHint: "Runs the checks again on the folder as it is now. Claude is not called.",
    checkingAgain: "Checking again",
    "mark.passed": "Checked",
    "mark.repaired": "Repaired",
    "mark.flaky": "Flaky",
    "mark.unsettled": "Unsettled",
    "mark.failed": "Check failed",
    "mark.passedHint": "Daive ran the action's checks: they passed.",
    "mark.repairedHint": "The checks passed after one repair by Claude.",
    "mark.flakyHint": "A check passed on a second try, on the same files.",
    "mark.unsettledHint": "The checks passed, but files changed while they ran.",
    "mark.failedHint": "A check of the action failed.",
    addCheck: "Add a check",
    /** "Try it" (`TryCommand`), refused. */
    "try.notHere": "That folder is not one of this workspace's.",
    "try.gone": "The folder is gone.",
    /** The launch dialog's line: the commands are in its tooltip. */
    launchThen: (p: { names: string }) => `Then checks: ${p.names}`,
  },
})
