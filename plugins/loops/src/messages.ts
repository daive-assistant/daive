import { defineMessages, type Formatters } from "@daive/sdk/i18n"

/** The sentences of the loops plugin. */
export const LoopsMessages = defineMessages("loops", {
  en: {
    kind: "Loop",
    kindPlural: "Loops",
    label: "Loop",
    description: "Claude starts over until a check I chose says it is done.",

    "input.goal": "Goal",
    "input.goal.help":
      "What to do each round. The loop’s Claude sees only this, not the conversation it comes from.",
    "input.check": "Check",
    "input.check.help": "Daive runs it after each round. Done when it succeeds.",
    "input.until": "Until",
    "input.until.help":
      "A number in what the check says: “# failed = 0”. Click it after a try. With a number, only the number counts.",
    "input.every": "Every",
    "input.every.help":
      "Minutes between two rounds. Empty: again at once; 15 for a loop without a check.",
    "input.rounds": "Rounds",
    "input.rounds.help": "Rounds that found nothing do not count.",
    "input.hours": "Hours",
    "input.hours.help": "Hours of work and planned rests. Time waiting for me does not count.",
    "input.dollars": "Dollars",
    "input.dollars.help": "An estimate by Claude Code, not a bill.",
    "input.mode": "Permission mode",
    "input.isolated": "Its own copy",
    "input.isolated.help": "Work in a copy of its own (a worktree).",

    "out.rounds": "Rounds",
    "out.value": "Last value",
    "out.did": "What it did",
    "out.learned": "What it learned",
    "out.outcome": "Outcome",

    "tool.check": "Ran the loop’s check",

    "issue.goal": "Say what to do each round.",
    "issue.until": "Write it like “# failed = 0”: # is the number.",
    "issue.untilWithoutCheck": "Until reads a number in what the check says: give a check first.",
    "issue.every": (p: { min: number; max: number }, f: Formatters) =>
      `Every is between ${f.number(p.min)} and ${f.number(p.max)} minutes.`,
    "issue.rounds": (p: { min: number; max: number }, f: Formatters) =>
      `Rounds is between ${f.number(p.min)} and ${f.number(p.max)}.`,
    "issue.hours": (p: { min: number; max: number }, f: Formatters) =>
      `Hours is between ${f.number(p.min)} and ${f.number(p.max)}.`,
    "issue.dollars": (p: { min: number; max: number }, f: Formatters) =>
      `Dollars is between ${f.number(p.min)} and ${f.number(p.max)}.`,

    "run.dry": "A loop cannot be tried dry: each round builds on the last.",
    "run.folderGone": "The folder of this loop is gone.",

    "round.label": (p: { n: number }) => `Round ${p.n}`,
    "round.stopped": (p: { n: number }) => `I stopped round ${p.n}.`,
    "round.tooLong": "The round took more than 90 minutes.",
    "round.turns": "The round reached its limit of turns.",
    "round.sessionLost": "The conversation of this round is gone.",

    "now.start": "Round 0: reading where it starts.",
    "now.round": (p: { n: number }) => `Round ${p.n}`,
    "now.roundAt": (p: { n: number; value: string }) => `Round ${p.n} · ${p.value}`,

    "rest.every": "Next round at its pace.",
    "rest.watch": "Next look in a while.",
    "rest.retry": "The last round failed: trying again soon.",
    "rest.hands": "Waiting 2 minutes after my last message.",
    "rest.claude": "Claude waits for something.",
    "rest.beside": "The conversation it came from is working.",

    "ask.stalled": "It is not getting better",
    "ask.bound.rounds": (p: { n: number }, f: Formatters) => `${f.number(p.n)} rounds done`,
    "ask.bound.hours": (p: { n: number }, f: Formatters) => `${f.number(p.n)} hours of work`,
    "ask.bound.dollars": (p: { n: number }, f: Formatters) => `$${f.number(p.n)} spent`,
    "ask.stuck": "Claude is stuck",
    "ask.measure": "Daive cannot measure",
    "ask.stopped": (p: { n: number }) => `I stopped round ${p.n}`,

    "mark.start": "Start",
    "mark.better": "Better",
    "mark.same": "Same",
    "mark.worse": "Worse",
    "mark.nothing": "Nothing new",
    "mark.did": "Did something",
    "mark.waits": "Claude waits",
    "mark.failed": "Failed",
    "mark.done": "Done",
    "mark.working": "Working",
    "mark.newTack": "New tack",

    "panel.label": "The rounds of this loop",
    "panel.error": "The rounds could not be read.",
    "panel.gone": "The rounds of this loop are no longer kept.",

    "pulse.label": "Rounds, one column each",
    "pulse.aria": (p: { what: string; values: string }) =>
      `${p.what}, round by round: ${p.values}.`,
    "pulse.unknown": "unknown",
    "pulse.best": (p: { best: string; goal: string }) => `best ${p.best} · done at ${p.goal}`,
    "pulse.goal": (p: { goal: string }) => `done at ${p.goal}`,
    "pulse.rounds": "rounds",
    "pulse.earlier": "Show earlier rounds",
    "pulse.column": (p: { round: string; mark: string; value: string }) =>
      `${p.round}, ${p.mark}${p.value === "" ? "" : `, ${p.value}`}`,
    "pulse.ended": (p: { round: string; mark: string }) => `${p.round} ended: ${p.mark}.`,

    "rounds.range": (p: { from: number; to: number }) => `Rounds ${p.from}–${p.to}`,
    "list.label": "Rounds of this loop, the latest first",
    "list.earlier": (p: { n: number }, f: Formatters) =>
      f.plural(p.n, { one: "Show 1 earlier round", other: `Show ${f.number(p.n)} earlier rounds` }),
    "list.nothing": (p: { n: number; from: string; to: string }, f: Formatters) =>
      `${f.number(p.n)} rounds, ${p.from} to ${p.to}`,
    "list.learned": "What Claude learned",
    "list.claudesWords": "Claude’s words",
    "list.output": "What the check said",
    "list.outputEmpty": "Nothing is kept of what the check said after this round.",
    "list.outputError": "What the check said could not be read.",
    "list.open": "Open the conversation",
    "list.late": (p: { late: string }) => `Started ${p.late} late: this machine was off or asleep.`,
    "list.sleep": (p: { at: string }) => `Until ${p.at} at the latest.`,

    "live.waiting": "Waiting",
    "live.working": "Working",
    "live.next": "next round",
    "live.retry": "retrying",
    "live.hands": "2 minutes after my last message, next round",
    "live.claude": (p: { at: string }) => `Claude waits, until ${p.at} at the latest`,
    "live.beside": "the conversation it came from is working",
    "live.onlyWhileRunning": "Only while Daive runs.",
    "live.roundNow": "Round now",
    "live.refused": "That order was refused.",

    "progress.rounds": (p: { n: number; of: number }, f: Formatters) =>
      `${f.number(p.n)} of ${f.number(p.of)} rounds`,
    "progress.hours": (p: { worked: string; of: number }, f: Formatters) =>
      `${p.worked} of ${f.number(p.of)} h`,
    "progress.dollars": (p: { spent: number; of: number }, f: Formatters) =>
      `${f.usd(p.spent)} of $${f.number(p.of)}`,

    "end.alreadyGood": "Nothing to do: the check already passes.",
    "end.done": (
      p: { from: string; to: string; rounds: number; duration: string; usd: number },
      f: Formatters,
    ) =>
      `Done: ${p.from} → ${p.to} in ${f.plural(p.rounds, { one: "1 round", other: `${f.number(p.rounds)} rounds` })}, ${p.duration}, ${f.usd(p.usd)}.`,
    "end.doneNoValue": (p: { rounds: number; duration: string; usd: number }, f: Formatters) =>
      `Done in ${f.plural(p.rounds, { one: "1 round", other: `${f.number(p.rounds)} rounds` })}, ${p.duration}, ${f.usd(p.usd)}.`,
    "end.watched": (p: { duration: string; did: number; rounds: number }, f: Formatters) =>
      `Watched for ${p.duration} of work: did something in ${f.number(p.did)} rounds out of ${f.number(p.rounds)}.`,
    "end.stopped": (p: { value: string }) =>
      `Stopped at ${p.value}. What it did stays in its folder.`,
    "end.stoppedNoValue": "Stopped. What it did stays in its folder.",
    "end.cut": (p: { n: number }) =>
      `Round ${p.n} was cut. Resume measures first, then does it again.`,
    "end.emptyCopy": "Nothing to read in its copy. Its setup may have failed: see the log.",

    "ask.needsMe": "Needs me",
    "ask.stalled.detail": (p: { best: string; n: number }) =>
      `The best is ${p.best}, since round ${p.n}. A new tack changed nothing.`,
    "ask.stalled.noBest": "No round did better. A new tack changed nothing.",
    "ask.stalled.help": "Write to it to help, then let it try again.",
    "ask.bound.rounds.detail": (p: { n: number }, f: Formatters) =>
      `Go on gives it ${f.number(p.n)} more rounds.`,
    "ask.bound.hours.detail": (p: { n: number }, f: Formatters) =>
      `Go on gives it ${f.number(p.n)} more hours.`,
    "ask.bound.dollars.detail": (p: { n: number }, f: Formatters) =>
      `An estimate by Claude Code. Go on gives it $${f.number(p.n)} more.`,
    "ask.stuck.failed": (p: { n: number; reason: string }, f: Formatters) =>
      `${f.number(p.n)} rounds failed: ${p.reason}`,
    "ask.stuck.blocked": "Claude said it is blocked. My answer lets it go on.",
    "ask.measure.noNumber": (p: { words: string }) =>
      `No number matched “${p.words}” in the last 2 rounds.`,
    "ask.measure.timedOut": "The check took more than 10 minutes, twice.",
    "ask.measure.notStarted": "The check did not run.",
    "ask.measure.refused": "I said no to running the check.",
    "ask.stopped.detail": "Write to it, or let it go on.",
    "ask.goOn": "Go on",
    "ask.unread": "What this loop waits for could not be read.",

    "shortcut.group": "Loop",

    "try.button": "Try it",
    "try.stop": "Stop",
    "try.before": "Try the check once: Daive shows what it says now.",
    "try.noCheck": "Write a check to try it.",
    "try.noPlace": "Choose where it runs to try it.",
    "try.running": "Running",
    "try.exit": (p: { code: number; duration: string }) => `Exit ${p.code} · ${p.duration}`,
    "try.timedOut": (p: { duration: string }) => `Timed out · ${p.duration}`,
    "try.notStarted": "Did not start",
    "try.stopped": "Stopped",
    "try.slow": "Still running. I can launch without waiting.",
    "try.notRun": "The check did not run. Fix the command first.",
    "try.passes": "It already passes. There is nothing to loop on yet.",
    "try.noMatch": (p: { words: string }) => `No number matches “${p.words}” in this output.`,
    "try.empty": "It printed nothing.",
    "try.output": "What the check said. Each number can be the goal.",
    "try.number": (p: { text: string; context: string }) =>
      `${p.text}, in “${p.context}”. Use as the goal.`,
    "try.failed": "The check could not be tried.",
    "try.beside": "Works beside this conversation: rounds wait while it works.",

    "sum.starts": (p: { value: string }) => `Starts at ${p.value}.`,
    "sum.doneAt": (p: { goal: string }) => `Done at ${p.goal}.`,
    "sum.doneAtMost": (p: { goal: string }) => `Done at ${p.goal} or less.`,
    "sum.doneAtLeast": (p: { goal: string }) => `Done at ${p.goal} or more.`,
    "sum.asks": (p: { n: number }, f: Formatters) =>
      `Asks me after ${f.number(p.n)} rounds without a better number.`,
    "sum.noNumber": (p: { n: number }, f: Formatters) =>
      `Without a number, it asks me after ${f.number(p.n)} rounds that do not pass. Point at a number to follow progress.`,
    "sum.claude": "Claude reruns the check through Daive; other commands it runs ask me first.",
    "sum.claudeAuto": "Claude reruns the check through Daive.",
    "sum.holds": (p: { workspace: string }) =>
      `It holds ${p.workspace} until it ends: other runs there wait.`,

    "order.notWaiting": "This loop is not waiting.",
    "order.notForMe": "This loop is not waiting for me.",
    "order.ended": "This loop has ended.",
  },
})

export default [LoopsMessages]
