import { defineMessages, type Formatters } from "@daive/sdk/i18n"

/** `3 files and 12 folders`, `12 folders`, `1 file`: what is there, without the zeros. */
const counted = (files: number, folders: number, f: Formatters): string => {
  const filesText = f.plural(files, { one: "1 file", other: `${files} files` })
  const foldersText = f.plural(folders, { one: "1 folder", other: `${folders} folders` })
  return files === 0 ? foldersText : folders === 0 ? filesText : `${filesText} and ${foldersText}`
}

/**
 * What the workspaces pages say, namespace `web.workspaces`: the list, the Add workspace dialog,
 * the workspace and worktree pages, the Settings tabs and the close-session worktree choice. The
 * refusals come from the server (`core.workspaces`).
 */
export const WorkspacesWebMessages = defineMessages("web.workspaces", {
  en: {
    title: "Workspaces",
    description: "The folders Claude works in: a git repository or a plain folder.",
    add: "Add a workspace",
    allWorkspaces: "All workspaces",
    emptyTitle: "No workspaces",
    emptyDescription:
      "A workspace is a folder Claude works in: a git repository, or a plain folder of documents.",
    readFailed: "The workspaces could not be read",
    list: "Workspaces",
    kindGit: "Git repository",
    kindFolder: "Folder",
    plainFolder: "plain folder",
    unavailable: "Folder not found",
    unavailableHint: (p: { path: string }) => `${p.path} no longer exists or cannot be read.`,
    sessionsCount: (p: { count: number }, f: Formatters) =>
      f.plural(p.count, { zero: "no sessions", one: "1 session", other: `${p.count} sessions` }),
    working: (p: { count: number }) => `${p.count} working`,
    waiting: (p: { count: number }) => `${p.count} waiting for me`,
    dirtyCount: (p: { count: number }, f: Formatters) =>
      f.plural(p.count, { one: "1 changed", other: `${p.count} changed` }),
    clean: "clean",
    settings: "Settings",
    remove: "Remove from Daive",
    more: (p: { name: string }) => `More actions on ${p.name}`,
    copyPath: "Copy the path",
    removeTitle: (p: { name: string }) => `Remove ${p.name} from Daive?`,
    removeBody: (p: { path: string }) =>
      `Daive forgets this workspace and what it knows of it. The folder ${p.path} and its worktrees are not touched: I can add it again whenever I want.`,
    removeConfirm: "Remove",
    addTitle: "Add a workspace",
    addDescription: "A folder of this machine: Claude will work in it in my sessions.",
    folder: "Folder",
    folderPlaceholder: "~/code/api",
    repoNote: "git repository",
    addedNote: "already added",
    repoVerdict: "Git repository: sessions, git state and worktrees.",
    folderVerdict: "Plain folder: sessions work, without a git panel.",
    name: "Name",
    nameHelp: "Shown everywhere in Daive.",
    advanced: "Advanced",
    idLabel: "ID",
    idHelp: "It names the workspace in addresses and never changes once added.",
    cancel: "Cancel",
    addSubmit: "Add",
    chooseFolder: "I pick a folder first.",
    workspace: "Workspace",
    notFoundTitle: "Workspace not found",
    notFoundMessage: "It may have been removed from Daive, or its ID is wrong.",
    seeAll: "See the workspaces",
    newSession: "New session",
    newSessionUnavailable: "Its folder is missing: no session can open in it.",
    unavailableBanner: (p: { path: string }) =>
      `Its folder is missing: ${p.path}. Check it on disk, or remove this workspace from Daive.`,
    sessionsTitle: "Sessions",
    search: "Search",
    searchSessions: "Search a session",
    noSessionIn: (p: { name: string }) => `No sessions in ${p.name}.`,
    noMatch: (p: { query: string }) => `No session matches “${p.query}”.`,
    showMore: "Show more",
    shownOf: (p: { shown: number; total: number }) => `${p.shown} of ${p.total}`,
    sessionsFailed: "The sessions could not be read",
    gitTitle: "Git",
    gitRefresh: "Read the git state again",
    gitFailed: "The git state could not be read",
    detached: "Detached HEAD",
    noUpstream: "no upstream branch",
    aheadBehind: (p: { ahead: number; behind: number }) => `${p.ahead} ahead, ${p.behind} behind`,
    changedFiles: (p: { count: number }, f: Formatters) =>
      f.plural(p.count, { one: "1 changed file", other: `${p.count} changed files` }),
    cleanTree: "Clean: nothing to commit.",
    filesTruncated: (p: { count: number }) => `List cut: Daive shows ${p.count} of them.`,
    readAt: "Read",
    notGitCard: "This folder is not a git repository: no branches or worktrees here.",
    worktreesTitle: "Worktrees",
    noWorktree:
      "No worktrees. A worktree is an isolated copy of the repository, on its own branch.",
    worktreesList: "Worktrees of the workspace",
    locked: "locked",
    lockedWhy: (p: { reason: string }) => `Locked: ${p.reason}`,
    lockedNoReason: "Locked in git, with no reason given.",
    gone: "folder gone",
    goneHint: "Its folder no longer exists: git keeps it in its list.",
    unreadable: "unreadable",
    unreadableHint: "Daive could not read its git state.",
    owned: "created by Daive",
    notOwned: "created outside Daive",
    versus: (p: { branch: string }) => `against ${p.branch}`,
    worktreeActions: (p: { branch: string }) => `More actions on the worktree ${p.branch}`,
    removeWorktree: "Delete this worktree",
    removeOnlyOwned: "Daive only deletes the worktrees it created.",
    removeLocked: "It is locked: unlock it in git first.",
    removeWorktreeTitle: (p: { branch: string }) => `Delete the worktree ${p.branch}?`,
    removeWorktreeBody: (p: { path: string; branch: string }) =>
      `Daive deletes the folder ${p.path}, then the branch ${p.branch}. It refuses if there are changed or untracked files, commits found nowhere else, or a session open in it: nothing is lost.`,
    removeWorktreeConfirm: "Delete",
    removeGone: "Its folder is already gone: “Clean up” takes it off the list.",
    removeBusy: "A session works in it: stop it first.",
    removeDetachedBody: (p: { path: string }) =>
      `Daive deletes the folder ${p.path}. It refuses if there are changed or untracked files, or a session open in it: nothing is lost.`,
    removeForce: "Delete even if work would be lost",
    removeForceHint:
      "Changed or untracked files are lost, even if Daive did not create this worktree. The branch stays if Daive did not create it or if commits exist nowhere else. Never while a session works in it.",
    pruneWorktrees: "Clean up",
    pruneHint: "Forget the worktrees whose folder is gone (git worktree prune).",
    pruneNothing: "No worktree lost its folder: nothing to clean up.",
    pruned: (p: { count: number }, f: Formatters) =>
      f.plural(p.count, {
        zero: "No worktree to forget.",
        one: "1 worktree forgotten: its folder was gone.",
        other: `${p.count} worktrees forgotten: their folder was gone.`,
      }),
    worktree: "Worktree",
    worktreeChip: "worktree",
    worktreeNotFound: "Worktree not found",
    worktreeNotFoundMessage: (p: { name: string; branch: string }) =>
      `No worktree of ${p.name} is on the branch ${p.branch}.`,
    backToWorkspace: (p: { name: string }) => `See ${p.name}`,
    statusTitle: "State",
    folderLabel: "Folder",
    distanceLabel: "Commits",
    changesLabel: "Files",
    sessionsHere: "Sessions in this worktree",
    noSessionHere: "No sessions in this worktree.",
    goneBanner:
      "The folder of this worktree is gone: git keeps it in its list until it is cleaned up.",
    lockedBanner: (p: { reason: string }) => `This worktree is locked in git: ${p.reason}`,
    lockedBannerNoReason: "This worktree is locked in git.",
    settingsTab: "Workspaces",
    settingsDescription: "The folders Daive knows, and how it creates its worktrees in them.",
    settingsWorkspace: "Workspace settings",
    settingsTable: "Workspaces of Daive",
    columnName: "Name",
    columnPath: "Folder",
    columnKind: "Kind",
    columnState: "State",
    available: "Available",
    generalSection: "General",
    pathHelp: "To change its folder, remove this workspace from Daive, then add the new one.",
    worktreesSection: "Worktrees",
    worktreesSectionDescription:
      "Where Daive creates the isolated copies of this repository, and how it names their branch.",
    rootLabel: "Worktrees folder",
    rootHelp: "Relative to the workspace's folder, or absolute.",
    templateLabel: "Branch template",
    templateHelp:
      "{name} is the name given at launch; {name|lower} puts it in lower case, {name|slug} turns it into an ID.",
    previewLabel: "Preview",
    previewBranch: (p: { name: string; branch: string }) =>
      `${p.name} gives the branch ${p.branch}`,
    previewFolder: (p: { path: string }) => `in ${p.path}`,
    dangerSection: "Remove from Daive",
    dangerDescription: "Daive forgets this workspace. The folder is not touched.",
    saved: "Saved.",
    closeWorktreeIntro: (p: { folder: string; branch: string }) =>
      `It works in the worktree ${p.folder} (branch ${p.branch}), created by Daive.`,
    closeKeep: "Keep the worktree",
    closeKeepDescription: "The folder and the branch stay: I can come back to them.",
    closeRemove: "Delete the worktree and its branch",
    closeRemoveDescription: "Only if nothing would be lost there: Daive checks first.",
    closeRemoveDirty: (p: { count: number }, f: Formatters) =>
      f.plural(p.count, {
        one: "1 uncommitted file: nothing is lost as long as I do not delete it myself.",
        other: `${p.count} uncommitted files: nothing is lost as long as I do not delete them myself.`,
      }),
    closeRemoveUnread: "Daive could not read its git state: it does not delete it.",
    closeReview: "See the changes first",
    closeReviewDescription: "The session's Changes tab opens.",
    closeChoice: "What to do with the worktree",
    changesTitle: "Changes",
    changesRefresh: "Refresh",
    changesEmpty: "Nothing changed in this folder.",
    changesFailed: "The changes could not be read",
    changesFiles: "Changed files",
    changesCount: (p: { count: number }, f: Formatters) =>
      f.plural(p.count, {
        one: `${p.count} file changed in this folder`,
        other: `${p.count} files changed in this folder`,
      }),
    "change.added": "Added",
    "change.untracked": "New",
    "change.modified": "Modified",
    "change.deleted": "Deleted",
    "change.renamed": "Renamed",
    "change.copied": "Copied",
    "change.conflict": "Conflict",
    "change.changed": "Changed",
    binaryFile: "Binary file: not shown.",
    patchCut: "Diff cut: too long to show here.",
    listCut: "List cut: Daive shows the first 300 files.",
    diffMode: "Diff layout",
    modeUnified: "Unified",
    modeSplit: "Side by side",
    noLines: "No lines to show: only the file's mode changed.",
    lineCounts: (p: { additions: number; deletions: number }) => `+${p.additions} −${p.deletions}`,
    sessionsOf: (p: { name: string }) => `The sessions of ${p.name}`,
    seeSessionsOf: (p: { count: number; name: string }) =>
      `See the ${p.count} sessions of ${p.name}`,
    otherWorktrees: "Other worktrees",
    showChanges: (p: { place: string }) => `See the changes of ${p.place}`,
    radarTitle: "Conflict radar",
    radarReading: "Comparing the copies.",
    radarNone: (p: { count: number }) =>
      `No file changed in two copies at once: ${p.count} copies compared.`,
    radarShared: (p: { lots: string }) => `changed in ${p.lots}`,
    fixFolder: "I pick a folder that exists and is not a workspace yet.",
    recipeSection: "What a new worktree gets",
    recipeDescription:
      "Files git ignores in my main checkout. A file is copied, a folder is cloned.",
    recipeReadAt: (p: { at: number }, f: Formatters) => `Read from main · ${f.time(p.at)}`,
    recipeReading: "Reading my main checkout",
    recipeEmpty: "Nothing to bring: my main checkout has no file git ignores.",
    recipeReadFailed: "My main checkout could not be read",
    recipeTruncated: "Only the first 5,000 ignored entries were read.",
    recipeList: "What a new worktree gets",
    recipeBring: (p: { name: string }) => `Bring ${p.name} into a new worktree`,
    recipeCount: (p: { files: number; folders: number }, f: Formatters) =>
      counted(p.files, p.folders, f),
    recipeSecret: "Secret",
    recipeSecretHelp:
      "Secret files go into worktrees I start, and into new branches made from the default one. A rule that checks out another branch gets none.",
    recipeSettingsLocalHelp: "Daive's sessions read my main checkout's own.",
    recipeLeftAlone: (p: { count: number }) => `And ${p.count} more, left alone.`,
    recipeShowOthers: "Show the others",
    recipeShowFewer: "Show fewer",
    recipeClones: "This disk clones: a cloned folder shares its data until it changes.",
    recipeLockSame: (p: { file: string; branch: string }) =>
      `${p.file} is the same in my main checkout and on ${p.branch}.`,
    recipeLockDiffers: (p: { file: string; branch: string }) =>
      `${p.file} differs on ${p.branch}: cloned dependencies are a head start only.`,
    recipeGets: (p: { files: number; folders: number }, f: Formatters) =>
      p.files === 0 && p.folders === 0
        ? "A new worktree gets nothing from my main checkout."
        : `A new worktree gets ${counted(p.files, p.folders, f)}.`,
    recipeLast: (p: { ms: number }, f: Formatters) =>
      `The last one was ready in ${f.number(p.ms / 1000, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} s.`,
    preparedLabel: "Prepared",
    preparing: "Preparing",
    openRun: "Open the run",
    readyIn: (p: { ms: number }, f: Formatters) =>
      `Ready in ${f.number(p.ms / 1000, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} s`,
    readyLeftOut: (p: { ms: number; count: number }, f: Formatters) =>
      `Ready in ${f.number(p.ms / 1000, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} s, ${p.count} left out`,
    preparedInterrupted:
      "Interrupted: Daive stopped while preparing it. The next launch here finishes it.",
    heldBack: "A rule made it on a branch that is not mine.",
    preparedDetails: "Details",
    preparedDetailsOf: (p: { name: string }) => `What Daive prepared in ${p.name}`,
    copiedLabel: "Copied",
    clonedLabel: "Cloned",
    leftOutLabel: "Left out",
    morePaths: (p: { count: number }, f: Formatters) =>
      f.plural(p.count, { one: "And 1 more path.", other: `And ${p.count} more paths.` }),
    removeAnswering: (p: { ports: string }) =>
      p.ports.includes(",")
        ? `Something still answers on ports ${p.ports}.`
        : `Something still answers on port ${p.ports}.`,
    portAnswers: (p: { port: number }) => `:${p.port} answers`,
    portOpen: (p: { port: number; name: string }) => `Open port ${p.port} of ${p.name}`,
    portsLabel: "Ports",
    portsRange: (p: { first: number; last: number }) =>
      p.first === p.last ? `${p.first}` : `${p.first} to ${p.last}`,
    portSilent: (p: { port: number }) => `${p.port}, nothing answers`,
    recipePorts: "Ports per worktree",
    recipePortsHelp: "Claude is told to use them.",
    recipeEnv: "Environment",
    recipeEnvHelp: "Kept in clear on this machine: no secret here.",
    recipeEnvName: "Name",
    recipeEnvValue: "Value",
    recipeEnvAdd: "Add",
    recipeEnvRemove: (p: { name: string }) => `Remove ${p.name || "this variable"}`,
    recipeEnvTemplates: "{port}, {port+1} and {name} are filled in for each worktree.",
    staleLockfile: (p: { file: string }) =>
      `${p.file} differs from the one its dependencies were cloned with: they are a head start only.`,
  },
})
