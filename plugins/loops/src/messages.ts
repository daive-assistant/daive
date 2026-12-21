import { defineMessages, type Formatters } from "@daive/sdk/i18n"

/** The sentences of the loops plugin. */
export const LoopsMessages = defineMessages("loops", {
  en: {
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

    "round.stopped": (p: { n: number }) => `I stopped round ${p.n}.`,
  },
})

export default [LoopsMessages]
