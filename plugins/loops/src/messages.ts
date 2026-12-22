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

    "issue.label": "Give it a name.",
    "issue.fileName": (p: { name: string }) =>
      `“${p.name}” cannot name a loop: lower case letters, digits and dashes, and not “new”. Rename its file.`,
    "issue.unreadable": (p: { reason: string }) => `This file cannot be read: ${p.reason}`,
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

    nav: "Loops",
    "page.title": "Loops",
    "page.description":
      "Claude starts over, round after round, until a check I chose says it is done.",
    "page.new": "New loop",
    "page.search": "Goal, check, folder",
    "page.error": "My loops could not be read.",
    "page.empty": "No loop yet",
    "page.emptyHelp":
      "A loop has a goal and a check, a command Daive runs after each round: Claude starts over until it passes. For example, “Make the unit tests pass”, checked with “pnpm test”, until it says “0 failed”.",
    "page.noMatch": "No loop matches.",
    "page.noMatchHelp": "Search for something else, or show them all.",
    "page.showAll": "Show all",
    "page.more": (p: { n: number }, f: Formatters) =>
      f.plural(p.n, { one: "Show 1 more", other: `Show ${f.number(p.n)} more` }),

    "group.waiting": "Waiting for me",
    "group.working": "At work",
    "group.kept": "Kept",
    "group.finished": "Finished",
    "filter.all": "All",
    "filter.label": "Which loops to show",

    "row.noGoal": "Loop",
    "row.round": (p: { n: number }) => `Round ${p.n}`,
    "row.rounds": (p: { n: number }, f: Formatters) =>
      f.plural(p.n, { one: "1 round", other: `${f.number(p.n)} rounds` }),
    "row.from": (p: { from: string; to: string }) => `${p.from} → ${p.to}`,
    "row.goal": (p: { goal: string }) => `done at ${p.goal}`,
    "row.watch": "No check: a watch",
    "row.open": "Open",
    "row.goOn": "Go on",
    "row.resume": "Resume",
    "row.stop": "Stop",
    "row.stopSure": "Stop it?",
    "row.again": "Start again",

    "kept.launch": "Launch",
    "kept.edit": "Edit",
    "kept.delete": "Delete",
    "kept.more": (p: { name: string }) => `More for ${p.name}`,
    "kept.bounds": (p: { rounds: number; hours: number; dollars: number }, f: Formatters) =>
      `${f.plural(p.rounds, { one: "1 round", other: `${f.number(p.rounds)} rounds` })}, ${f.number(p.hours)} h, $${f.number(p.dollars)} at most`,
    "kept.problem": "Cannot be launched",
    "kept.runs": (p: { n: number }, f: Formatters) =>
      f.plural(p.n, { zero: "Never launched", one: "1 run", other: `${f.number(p.n)} runs` }),
    "delete.title": (p: { name: string }) => `Delete “${p.name}”?`,
    "delete.body": "Its file goes from the project. Its runs stay.",
    "delete.confirm": "Delete",
    "delete.done": (p: { name: string }) => `“${p.name}” is deleted.`,

    "form.newTitle": "New loop",
    "form.newDescription":
      "Say what to do and how Daive sees that it is done. Nothing starts before I say so.",
    "form.keptIn": "Kept in the project, in",
    "form.fromRun": "Filled in from a run of mine.",
    "form.loading": "Loop",
    "form.notFound": "Loop not found",
    "form.notFoundHelp": "Its file is not in the project any more, or its name changed.",
    "form.back": "Back to loops",
    "form.unreadable": "This file cannot be read as a loop",
    "form.unreadableHelp": "Fix it by hand, or delete it: Daive never writes over it.",
    "form.stale": "Its file changed while I was editing.",
    "form.reload": "Load it again",
    "form.keepMine": "Keep mine",

    "section.review": "Review",
    "section.review.help": "What it will do, before it starts.",
    "section.goal": "Goal",
    "section.goal.help": "What Claude does each round.",
    "section.check": "Check",
    "section.check.help": "How Daive sees that it is done. Claude never says it.",
    "section.where": "Where",
    "section.where.help": "The folder the rounds work in, and what Claude may do there.",
    "section.bounds": "Bounds",
    "section.bounds.help": "The first one reached, it stops and asks me before it goes on.",

    "field.name": "Name",
    "field.name.help": "What it is called here, and in the menus it is launched from.",
    "field.goal": "What to do each round",
    "field.goal.help":
      "The loop’s Claude sees only this, not where I come from: say all it must know.",
    "field.goal.placeholder": "Make the unit tests pass. Fix the code, never the tests.",
    "field.done": "It is done when",
    "done.pass": "A command succeeds",
    "done.pass.help": "“pnpm test” exits without an error.",
    "done.number": "A number is reached",
    "done.number.help": "“3 failed” comes down to 0. Daive follows it round by round.",
    "done.watch": "Never: it watches",
    "done.watch.help": "No check. Claude looks again and again, until a bound.",
    "field.check": "The command",
    "field.check.help": "Daive runs it as me, in the folder of the loop, after each round.",
    "field.until": "Until",
    "field.until.help":
      "# is the number: “# failed = 0”, “coverage #% >= 80”. Try the check, then click one.",
    "field.try": "Try the check",
    "field.workspace": "Workspace",
    "field.workspace.placeholder": "Choose a folder",
    "field.workspace.keptHelp": "Not kept in its file: each launch chooses its own.",
    "field.noWorkspace": "Daive knows no folder yet.",
    "field.addWorkspace": "Add a workspace",
    "field.isolated": "Work in a copy of its own",
    "field.isolated.help":
      "A worktree on a branch of its own: my folder stays free, and I read the diff after.",
    "field.mode": "Permission mode",
    "field.every": "Every",
    "field.every.unit": "minutes",
    "field.every.help": "Between two rounds. Empty: again at once.",
    "field.every.watchHelp": "Between two looks. Empty: 15 after one that found nothing.",
    "field.rounds": "Rounds",
    "field.rounds.unit": "rounds",
    "field.hours": "Work",
    "field.hours.unit": "hours",
    "field.dollars": "Spending",
    "field.dollars.unit": "dollars",

    "issue.check": "Write the command Daive runs after each round.",
    "issue.untilMissing": "Say which number to reach, or try the check and click it.",
    "issue.workspace": "Choose the folder it works in.",

    "glance.title": "What it will do",
    "glance.measure": "Measure",
    "glance.rounds": "Round after round",
    "glance.stuck": "When it stalls",
    "glance.look": "Look after look",
    "glance.ends": "The end",
    "glance.zero": "Runs the check once, without Claude: already good, it ends there.",
    "glance.round": "Claude works on the goal, then Daive runs the check again.",
    "glance.watchRound": "Claude looks, and does something when there is something to do.",
    "glance.stalled": (p: { tack: number; ask: number }, f: Formatters) =>
      `${f.number(p.tack)} rounds without better: another way. ${f.number(p.ask)}: it asks me.`,
    "glance.done.pass": "The check succeeds: it is done.",
    "glance.done.goal": "The number reaches its goal: it is done.",
    "glance.done.number": (p: { goal: string }) => `The check says ${p.goal}: it is done.`,
    "glance.done.watch": "A bound is reached: it ends.",

    "bar.ready": "Ready to start",
    "bar.kept": "Everything is saved",
    "bar.unsaved": "Not saved yet",
    "bar.toFix": (p: { n: number }, f: Formatters) =>
      f.plural(p.n, { one: "1 thing to fill in", other: `${f.number(p.n)} things to fill in` }),
    "bar.start": "Start the loop",
    "bar.saveFirst": "Save my changes first.",
    "bar.save": "Save it",
    "bar.saveChanges": "Save",
    "bar.discard": "Discard",
    "bar.discardSure": "Discard?",
    "bar.saved": (p: { name: string }) => `“${p.name}” is kept in the project.`,
    "keep.title": "Save this loop",
    "keep.body":
      "It is kept in the project, in git: I launch it again from here, a workflow or a schedule.",
    "keep.name": "Name",
    "keep.placeholder": "Unit tests",
    "keep.cancel": "Cancel",

    "refused.issues": "Fix what is marked first.",
    "refused.unknown": (p: { name: string }) => `The loop “${p.name}” is not there any more.`,
    "refused.changed": "Its file changed since it was read here. Load it again first.",
    "refused.write": (p: { reason: string }) => `Its file could not be written: ${p.reason}`,

    "order.notWaiting": "This loop is not waiting.",
    "order.notForMe": "This loop is not waiting for me.",
    "order.ended": "This loop has ended.",
  },
})

export default [LoopsMessages]
