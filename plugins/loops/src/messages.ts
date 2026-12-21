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

    "ask.stalled": "It is not getting better",
    "ask.bound.rounds": (p: { n: number }, f: Formatters) => `${f.number(p.n)} rounds done`,
    "ask.bound.hours": (p: { n: number }, f: Formatters) => `${f.number(p.n)} hours of work`,
    "ask.bound.dollars": (p: { n: number }, f: Formatters) => `$${f.number(p.n)} spent`,
    "ask.stuck": "Claude is stuck",
    "ask.measure": "Daive cannot measure",
    "ask.stopped": (p: { n: number }) => `I stopped round ${p.n}`,

    "order.notWaiting": "This loop is not waiting.",
    "order.notForMe": "This loop is not waiting for me.",
    "order.ended": "This loop has ended.",
  },
})

export default [LoopsMessages]
