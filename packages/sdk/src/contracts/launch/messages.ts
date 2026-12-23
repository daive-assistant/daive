import { defineMessages } from "../../i18n/index.ts"

/** What the planner, the launcher and the launch dialog say, namespace `core.launch`. */
export const LaunchMessages = defineMessages("core.launch", {
  en: {
    unknownSubject: "Action not found.",
    unknownAction: "This action no longer exists.",
    unlistedAction:
      "I alone start this action, by hand: no automation, plugin or other run launches it.",
    differentWorkspaces: "These targets are in different workspaces.",
    workspaceUnknown: "This workspace no longer exists in Daive.",
    workspaceUnavailable: (p: { name: string }) => `The folder of ${p.name} is missing.`,
    notGit: (p: { name: string }) => `${p.name} is not a git repository: no worktree is possible.`,
    noName: "The worktree needs a name.",
    noBranchName: "Its name gives no branch name: put a letter or a digit in it.",
    badBranchName: (p: { branch: string }) => `git does not take “${p.branch}” as a branch name.`,
    noBranch: (p: { target: string }) => `${p.target} names no branch.`,
    refused: "Launch refused: something is missing.",
    changed: "What would run changed since the dialog opened: the values were read again.",
    targetGone: "A target could not be read again: launch refused.",
    childInData: "A run launched by another never runs in a plugin's data.",
    notAChild: "This run was not launched by this one.",
    notFromRun:
      "This plugin launches nothing from this run: the run is not calling any of its tools right now.",
    sessionGone: "The session it was asked from is no longer here.",
    nobodyBehind: "Nobody is behind this session: it launches nothing.",
    dryRunRefused: "This action cannot be tried as a dry run: its kind does not say it can.",
    dryRunStepRefused: (p: { action: string }) =>
      `This dry run cannot launch ${p.action}: its kind does not say it can run as a dry run.`,
    continueGone: "The session to take up is gone: the run that opened it is not here any more.",
    continueNotMine: "Only a session of the same run, or of a run I launched, can be taken up.",
    continueNotOver: (p: { action: string }) =>
      `${p.action} did not end well: its session cannot be taken up.`,
    continueNoSession: (p: { action: string }) =>
      `${p.action} opened no session that a message can take up.`,
    continueBusy: "Another run is at work in this session: a message waits for its end.",
    reuseGone:
      "A run to start again from is gone: it no longer exists, has not ended, is of another workspace or its folder was removed.",
    reuseNotMine:
      "Only I start again from kept steps, by hand: no automation, plugin or other run does.",
    tooManyTargets: (p: { max: number }) => `At most ${p.max} targets in one launch.`,
    /** `Need.Busy`, and the refusal of a launch for it. */
    busy: (p: { target: string }) => `Already running on ${p.target}`,
  },
})
