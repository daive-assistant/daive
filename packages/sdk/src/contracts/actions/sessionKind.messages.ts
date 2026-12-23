import { defineMessages } from "../../i18n/index.ts"

/**
 * The words of the core's `session` action kind, namespace `core.session`: its three definitions,
 * their inputs and the kind's own label.
 */
export const SessionKindMessages = defineMessages("core.session", {
  en: {
    kind: "Sessions",
    new: "New session",
    "new.description": "A conversation with Claude Code, where the target is.",
    isolated: "Session in an isolated copy",
    "isolated.description":
      "A conversation with Claude Code in a worktree of its own, on a branch named after it.",
    branch: "Session on its branch",
    "branch.description": "A conversation with Claude Code in a worktree of the target's branch.",
    "input.name": "Name",
    "input.name.help": "The name of the session, and of its worktree and branch when it has one.",
    "input.name.new.help":
      "The name of the session. Without one, it takes the name of the folder it works in.",
    "input.message": "First message",
    "input.message.help":
      "Sent to Claude as it opens. Without one, a session launched on a target starts by naming it (“Work on merge request team/api!42.”), and a workspace's waits.",
    "input.base": "Start from the branch",
    "input.base.help": "Without one, the worktree starts from the default branch.",
    "input.isolated": "Work on an isolated copy",
    "input.isolated.help":
      "A worktree of its own, on a branch named after the session: the main folder stays as it is.",
    "input.mode": "Mode",
    "input.mode.default": "Ask me before acting",
    "input.mode.acceptEdits": "Accept file edits",
    "input.mode.plan": "Plan first",
    "input.mode.auto": "Auto",
    "input.model": "Model",
    "input.model.default": "Default",
    // The run of a session Claude launched, which follows it until Claude answered.
    "run.asleep": "Claude sleeps until what it waits for happens, or its deadline.",
    "run.blocked": "Claude is blocked and waits for my answer.",
    "run.limit": "Claude reached its turn limit.",
    "run.failed": (p: { reason: string }) => `Claude Code failed: ${p.reason}`,
    "run.noSession": "This run opened no session.",
    "run.sessionLost": "This run's session no longer exists.",
  },
})
