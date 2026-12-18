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
    tabMark: (p: { count: number; at: number }, f: Formatters) => `${p.count} · ${f.time(p.at)}`,
    list: "What waits for me",
    readFailed: "I could not read what waits for me.",
    emptyTitle: "Nothing waits for me",
    emptyDescription:
      "What needs my answer, my go-ahead or my eyes shows here, the most urgent first.",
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
    noLongerWaits: "No longer waits for me",
    newAbove: (p: { count: number }, f: Formatters) =>
      f.plural(p.count, { one: "1 new above", other: `${p.count} new above` }),
    showNewAbove: "Show them",
    showMore: (p: { count: number }) => `Show ${p.count} more`,
    markAllRead: "Mark all read",
    markAllReadConfirm: "Mark them all read?",
    dismissAll: "Dismiss all",
    dismissAllConfirm: "Dismiss them all?",
    "done.dismiss": "Dismiss",
    "done.read": "Mark read",
    "done.hide": "Hide",
    openSession: "Open session",
    openRun: "Open run",
    openLine: (p: { title: string }) => `Open ${p.title} here`,
    closeLine: (p: { title: string }) => `Close ${p.title}`,
    resume: "Resume",
    resumed: "It goes on",
    runWaits: "What it waits for is on its page.",
    runGone: "I could not read this run.",
    lastWords: "Its last words",
    reply: "Reply",
    replyLabel: (p: { title: string }) => `Reply to ${p.title}`,
    send: "Send",
    reconnecting: "Reconnecting",
    "keys.move": "move",
    "keys.open": "open",
    "keys.answer": "answer",
    "keys.done": "done",
    "keys.page": "open its page",
    "keys.admit": "show the new above",
    "keys.overlay": "from anywhere",
    overlayLabel: "What waits for me, over the page",
    overlayCount: (p: { at: number; of: number }) => `Needs me · ${p.at} of ${p.of}`,
    overlayEmpty: "Nothing waits for me",
    overlayEmptyDescription: "What needs my answer shows here, the most urgent first.",
    here: (p: { because: string }) => `Here because ${p.because}`,
    next: (p: { title: string }) => `Next: ${p.title}`,
    openIt: "Open it",
    backToMyPage: "back to my page",
    backToDesk: (p: { count: number }) => (p.count === 0 ? "Desk" : `Desk · ${p.count} left`),
    shortcutsGroup: "Desk",
    "shortcut.next": "Next line",
    "shortcut.previous": "Previous line",
    "shortcut.done": "Done: dismiss, mark read or hide",
    "shortcut.admit": "Show the new lines above",
  },
})
