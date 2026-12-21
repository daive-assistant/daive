import { defineMessages, type Formatters } from "../../i18n/index.ts"

/**
 * What the workspaces context says, namespace `core.workspaces`: refusals of adding, changing and
 * placing, the reasons a worktree is not removed ("nothing is lost"), and the failures of git
 * reads. Daive speaks of itself in the third person; `workspace`, `worktree` and `branch` names stay
 * as they are.
 */
export const WorkspacesMessages = defineMessages("core.workspaces", {
  en: {
    unknown: (p: { id: string }) => `Daive knows no workspace “${p.id}”.`,
    pathRelative: "The path must be absolute, for example ~/code/api.",
    pathMissing: "This path does not exist.",
    notFolder: "This is not a folder.",
    unreadable: "Daive cannot read this folder.",
    alreadyAdded: (p: { name: string }) => `Already added, as ${p.name}.`,
    nameEmpty: "The name is empty.",
    nameTooLong: (p: { max: number }) => `The name has at most ${p.max} characters.`,
    unavailable: (p: { name: string; path: string }) =>
      `The folder of ${p.name} cannot be found: ${p.path}.`,
    notGit: (p: { name: string }) =>
      `${p.name} is not a git repository: no branches or worktrees here.`,
    rootEmpty: "The worktrees folder is empty.",
    templateWithoutName: "The branch template must hold {name}, {name|lower} or {name|slug}.",
    branchInvalid: (p: { branch: string }) => `“${p.branch}” is not a valid branch name.`,
    policyRefused: "These worktree settings do not fit.",
    recipeRefused: "This recipe does not fit.",
    "recipe.name": "A name holds no slash and at most 255 characters.",
    "recipe.choiceTwice": (p: { name: string }) => `${p.name} is chosen twice.`,
    "recipe.choicesTooMany": (p: { max: number }) => `At most ${p.max} choices.`,
    "recipe.envTooMany": (p: { max: number }) => `At most ${p.max} variables.`,
    "recipe.envTwice": (p: { name: string }) => `${p.name} is set twice.`,
    "recipe.envReserved": (p: { name: string }) =>
      `${p.name} is Daive's own, or one its programs need as they are: it cannot be set here.`,
    "recipe.envValue": (p: { max: number }) =>
      `A value is one line of at most ${p.max} characters.`,
    "recipe.envTemplate": (p: { template: string; ports: number }, f: Formatters) =>
      `${p.template} asks for a port this worktree does not have: it has ${f.plural(p.ports, {
        zero: "none",
        one: "1",
        other: `${p.ports}`,
      })}.`,
    "recipe.setupLine": (p: { max: number }) =>
      `The setup command is one line of at most ${p.max} characters.`,
    radarRefused: "These radar settings do not fit.",
    "radar.ignoreTooMany": (p: { max: number }) => `At most ${p.max} ignored paths.`,
    "radar.patternLine": (p: { max: number }) =>
      `A pattern is one line of at most ${p.max} characters.`,
    worktreeMissing: (p: { branch: string }) =>
      `No worktree of this workspace is on the branch ${p.branch}.`,
    worktreeGone: (p: { branch: string }) => `The folder of the worktree ${p.branch} is gone.`,
    baseMissing: (p: { base: string }) => `The base branch ${p.base} does not exist.`,
    noDefaultBranch: "Daive cannot find the default branch of this repository.",
    noRemote: "This repository has no origin remote: Daive cannot fetch a branch.",
    remoteBranchMissing: (p: { branch: string }) =>
      `The branch ${p.branch} does not exist on origin.`,
    fetchFailed: (p: { branch: string; reason: string }) =>
      `Daive could not fetch the branch ${p.branch}: ${p.reason}`,
    diverged: (p: { branch: string; ahead: number; behind: number }, f: Formatters) =>
      `The branch ${p.branch} diverged from origin/${p.branch} (${f.plural(p.ahead, {
        one: `${p.ahead} local commit`,
        other: `${p.ahead} local commits`,
      })}, ${p.behind} remote): Daive leaves it alone, nothing is lost.`,
    branchInMain: (p: { branch: string }) =>
      `The branch ${p.branch} is the one of the workspace's own folder: Daive creates no worktree on it.`,
    branchElsewhere: (p: { branch: string; path: string }) =>
      `The branch ${p.branch} is already taken by the worktree ${p.path}.`,
    noFolderLeft: (p: { folder: string }) =>
      `No free name is left for the worktree folder ${p.folder}.`,
    gitFailed: (p: { reason: string }) => `Git refused: ${p.reason}`,
    gitExited: (p: { code: string }) => `Git refused, with exit code ${p.code}.`,
    gitTimedOut: (p: { command: string }) =>
      `git ${p.command} did not answer in time: Daive stopped it.`,
    gitUnreadable: (p: { reason: string }) => `Git does not answer in this folder: ${p.reason}`,
    "removal.notFound": "This worktree no longer exists, or is no longer on this branch.",
    "removal.main": "This is the workspace's own folder: Daive never deletes it.",
    "removal.notOwned":
      "Daive did not create this worktree: it does not delete it, nothing is lost.",
    "removal.outsideRoot":
      "This worktree is outside the worktrees folder of the workspace: Daive does not delete it.",
    "removal.locked": (p: { reason: string }) =>
      `This worktree is locked (${p.reason}): Daive does not delete it.`,
    "removal.gone": "Its folder is already gone: there is nothing to delete.",
    "removal.busy": "A session works in it: stop it first. Nothing is lost.",
    "removal.changed": (p: { count: number }, f: Formatters) =>
      `${f.plural(p.count, {
        one: "1 changed or untracked file",
        other: `${p.count} changed or untracked files`,
      })}: Daive deletes nothing, nothing is lost.`,
    "removal.unpushed": (p: { count: number }, f: Formatters) =>
      `${f.plural(p.count, {
        one: "1 commit is",
        other: `${p.count} commits are`,
      })} on no other branch or remote: Daive deletes nothing, nothing is lost.`,
    "removal.unreadable": "Git does not say whether work would be lost: Daive deletes nothing.",
    "removal.failed": (p: { reason: string }) => `Git did not delete the worktree: ${p.reason}`,
    pruneFailed: (p: { reason: string }) => `Git did not clean up the worktrees: ${p.reason}`,
    "removal.copiesChanged": (p: { paths: string }) =>
      `${p.paths} was changed here since Daive copied it. Copy what I need first.`,
    "skip.notIgnored": "not ignored on this branch, so it could be committed",
    "skip.folderMissing": "its folder is not on this branch",
    "skip.alreadyThere": "already there",
    "skip.noClone": "this disk cannot clone",
    "skip.changed": "changed while it was cloned",
    "skip.slow": "took more than 60 s to clone",
    "skip.notMine": "secret, and this branch is not mine",
    "skip.failed": (p: { reason: string }) => `could not be cloned: ${p.reason}`,
    "setup.notMine": "not run: this branch is not mine",
    "setup.timedOut": (p: { minutes: number }) => `stopped after ${p.minutes} min`,
    "setup.notStarted": "could not start",
    "noClone.disk": "This disk cannot clone: folders are left out, never copied in full.",
    "noClone.otherDisk": "The worktrees folder is on another disk: folders are left out.",
    "noClone.system": "Daive clones folders on macOS and Linux only: folders are left out.",
  },
})
