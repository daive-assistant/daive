import { defineMessages, type Formatters } from "@daive/sdk/i18n"

/**
 * What the desk says, namespace `web.desk`: its page, the name and the rule of each place of the
 * order, and the time on a line. What waits on a line, and why it is there, are the server's
 * (`core.attention`).
 */
export const DeskWebMessages = defineMessages("web.desk", {
  en: {
    title: "Desk",
    waiting: (p: { count: number }, f: Formatters) =>
      f.plural(p.count, { one: "1 waits for me", other: `${p.count} wait for me` }),
    nextStop: (p: { at: number }, f: Formatters) => `Claude stops next at ${f.time(p.at)}`,
    list: "What waits for me",
    readFailed: "I could not read what waits for me.",
    emptyTitle: "Nothing waits for me",
    emptyDescription: "What needs my answer, my go-ahead or my eyes shows here, the most urgent first.",
    automationsWaiting: (p: { count: number }, f: Formatters) =>
      f.plural(p.count, {
        one: "1 automation waits for my go-ahead",
        other: `${p.count} automations wait for my go-ahead`,
      }),
    "tier.expiring": "About to stop",
    "tier.blocking": "Blocking work",
    "tier.approve": "To approve",
    "tier.broken": "Broken",
    "tier.review": "To review",
    "rule.expiring": "Claude stops if I say nothing · soonest first",
    "rule.blocking": "Nothing moves in them until I answer · longest first",
    "rule.approve": "They start on my yes · longest first",
    "rule.broken": "They stay broken until I act · oldest first",
    "rule.review": "Nothing is blocked · oldest first",
    first: (p: { because: string }) => `First because ${p.because}`,
    stops: (p: { at: number; now: number }, f: Formatters) =>
      `stops ${f.time(p.at)} · ${f.relativeTime(p.at, p.now)}`,
    since: (p: { at: number }, f: Formatters) => `since ${f.time(p.at)}`,
    detail: (p: { tool: string; input: string }) =>
      p.input === "" ? p.tool : `${p.tool} · ${p.input}`,
  },
})
