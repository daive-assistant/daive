import { defineMessages, type Formatters } from "../../i18n/index.ts"

/**
 * What the attention context says, namespace `core.attention`: what waits for me on each line of
 * the desk (`why.*`), where it is (`context.*`), its title when it is a run, and why it is at its
 * place (`because.*`, the key the line is sorted by, in words).
 */
export const AttentionMessages = defineMessages("core.attention", {
  en: {
    "why.permission": (p: { tool: string }) => `Claude asks to use ${p.tool}`,
    "why.question": "Claude asks me a question",
    "why.plan": "Claude waits for my review of its plan",
    "why.confirm": "A write waits for my yes",
    "why.secret": "Claude needs a secret I type",
    "why.runReply": "The agent waits for my reply",
    "why.runKind": "It asks me something",
    "why.runConfirm": "It waits for my yes",
    "why.runAsk": "It asks me a question",
    "why.runWaiting": "It waits for me",
    "why.held": "It waits for my go-ahead to start",
    "why.runFailed": "It failed",
    "why.runCut": "A restart cut it",
    "why.sessionFailed": "Its last answer failed",
    "why.sessionCut": "A restart cut its answer",
    "why.sessionFinished": "Its answer is ready",
    "why.runSucceeded": "Its result is ready",
    /** Claude answered a review I sent: how many of its open notes have lines that moved. */
    "why.reviewAnswered": (p: { changed: number; open: number }, f: Formatters) =>
      `Claude answered my review: ${p.changed} of ${f.plural(p.open, { one: `${p.open} note`, other: `${p.open} notes` })} changed`,
    /** Two of my sessions change the same lines in two worktrees. */
    "why.collision": "The longer they go on, the bigger the merge.",
    "why.collisionTold": "I told both, and it is still there.",
    /** A result ready whose receipt flags it: what Daive saw, after what it says. */
    "why.sessionFinishedStale": "Its answer is ready · edited after the last check",
    "why.sessionFinishedFailed": "Its answer is ready · a check failed",
    "why.runSucceededStale": "Its result is ready · edited after the last check",
    "why.runSucceededFailed": "Its result is ready · a check failed",
    /** A run: its action, and the targets it was launched on. */
    "title.run": (p: { action: string; targets: string }) =>
      p.targets === "" ? p.action : `${p.action} on ${p.targets}`,
    "title.collision": "Same lines in two worktrees",
    /** The two sessions of a collision, and where: its first file, and how many more clash. */
    "context.collision": (p: { a: string; b: string; path: string; more: number }, f: Formatters) =>
      `${p.a} ⇄ ${p.b} · ${p.path}${p.more > 0 ? ` (+${f.plural(p.more, { one: `${p.more} file`, other: `${p.more} files` })})` : ""}`,
    /** Where a session works: its workspace, and its branch when it has a worktree. */
    "context.where": (p: { workspace: string; branch: string }) =>
      p.branch === "" ? p.workspace : `${p.workspace} · ${p.branch}`,
    /** A session a run opened: the run it is part of. */
    "context.forRun": (p: { run: string }) => `for ${p.run}`,
    /** A snooze asked of a line that no longer waits for me. */
    "snooze.gone": "That no longer waits for me.",
    "because.expiring": (p: { at: number }, f: Formatters) =>
      `Claude stops at ${f.time(p.at)} if I say nothing`,
    "because.blocking": (p: { at: number }, f: Formatters) =>
      `nothing moves in it until I answer, since ${f.time(p.at)}`,
    "because.approve": (p: { at: number }, f: Formatters) =>
      `it starts on my yes, held since ${f.time(p.at)}`,
    "because.broken": (p: { at: number }, f: Formatters) =>
      `it stays broken until I act, since ${f.time(p.at)}`,
    "because.review": (p: { at: number }, f: Formatters) =>
      `nothing is blocked, ready since ${f.time(p.at)}`,
  },
})
