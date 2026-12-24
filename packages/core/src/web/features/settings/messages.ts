import { defineMessages, type Formatters } from "@daive/sdk/i18n"

/** What Settings says, namespace `web.settings`. */
export const SettingsWebMessages = defineMessages("web.settings", {
  en: {
    title: "Settings",
    headerDescription: "Daive's settings, saved in",
    menu: "Settings menu",
    filterMenu: "Filter the settings",
    pageMenu: "Sections of the page",
    plugins: "Plugins",
    interface: "Interface",
    interfaceIntro: "The look of Daive, saved as soon as I change it.",
    theme: "Theme",
    themeHelp:
      "“System” follows the computer's light or dark setting. The switch in the menu changes it too.",
    themeSystem: "System",
    themeLight: "Light",
    themeDark: "Dark",
    saved: "Saved",
    preferenceFailed: "The setting was not saved.",
    sessions: "Sessions",
    sessionsIntro:
      "What a new session offers first, what Daive does with a request left unanswered, what counts as a check, and where a new workspace puts its worktrees.",
    preferencesReadFailed: "My settings could not be read",
    newSession: "New session",
    newSessionHelp: "What the New session dialog offers first.",
    permissionMode: "Permission mode",
    permissionModeHelp: "What Claude Code does without asking me.",
    modeDefault: "Ask me",
    modeAcceptEdits: "Accept edits",
    modePlan: "Plan first",
    modeAuto: "Auto",
    model: "Model",
    modelHelp: "The sessions I open next take it; I can change it in each one.",
    modelClaudeCode: "Default",
    effort: "Effort",
    effortHelp: "How much Claude thinks before it answers, for the models that take it.",
    effortClaudeCode: "Default",
    waiting: "When a session waits for me",
    waitingHelp: "What Daive does with a request I do not answer.",
    parkAfter: "Park after",
    parkAfterHelp:
      "Past this delay, Claude ends its turn and the request stays: answering it resumes the session, even after a restart.",
    parkAfterInvalid: (p: { min: number; max: number }, f: Formatters) =>
      `A whole number of minutes, from ${f.number(p.min)} to ${f.number(p.max)}.`,
    minutes: "min",
    worktrees: "Worktrees of a new workspace",
    worktreesHelp:
      "Where Daive creates the isolated copies of a repository I add, and how it names their branch. Each workspace keeps its own afterwards.",
    worktreesRoot: "Worktrees folder",
    worktreesRootHelp: "Relative to the workspace's folder, or absolute.",
    worktreesBranch: "Branch template",
    worktreesBranchHelp:
      "{name} is the name given at launch; {name|lower} puts it in lower case, {name|slug} turns it into an ID.",
    worktreesIncomplete: "A folder and a branch template are both needed.",
    worktreesPreview: "Preview",
    worktreesPreviewBranch: (p: { name: string; branch: string }) =>
      `${p.name} gives the branch ${p.branch}`,
    worktreesPreviewFolder: (p: { folder: string }) => `in ${p.folder}`,
    checks: "Checks",
    checksHelp:
      "What the line under Claude's answer counts as a check. Daive knows the usual ones (vitest, pytest, pnpm test, tsc, eslint…) and the scripts of a project's package.json; add my own commands here.",
    checkCommand: "Command",
    checkCommandHelp: "A command that starts with this counts: ./ci.sh, make verify.",
    checkCommandAt: (p: { position: number }, f: Formatters) =>
      `Command of check ${f.number(p.position)}`,
    checkKindTest: "Tests",
    checkKindTypecheck: "Type check",
    checkKindLint: "Lint",
    checkKindBuild: "Build",
    checkKindsLabel: "What it checks",
    checkAdd: "Add a command",
    checkRemove: (p: { command: string }) =>
      `Remove ${p.command === "" ? "this command" : p.command}`,
    checksNone: "No command of mine yet.",
    checksIncomplete: "Each command needs its text and what it checks.",
    connection: "Connection",
    pluginSettingsGroup: "Settings",
    plugin: "Plugin settings",
    pluginUnknown:
      "The project lists no such plugin, or it does not run: it is off, or it did not start.",
    pluginUnknownHelp: "Its settings show here once it runs.",
    seePlugins: "See plugins",
    pluginReadFailed: "The plugins' settings could not be read",
    pluginsPage: "Plugins page",
    experimental: "Experimental",
    /** A plugin whose manifest declares `"reads": ["sessionEdits"]`: what it reads of my sessions. */
    readsSessionEdits:
      "It reads the code Claude writes in my sessions, and up to 400 characters of the words that led to each edit: never the rest of the conversation.",
    /** A plugin whose manifest declares `"reads": ["conversations"]`. */
    readsConversations:
      "It reads what is said in my sessions, my messages and what Claude says: never what a tool was called with nor what it answered.",
    checkNeeds: (p: { fields: string }) => `To fill in before testing: ${p.fields}`,
    fixFirst: "Fix the fields marked before saving.",
    secretSet: "In the vault",
    secretUnset: "Not set",
    secretClosed: "The vault is locked",
    secretAdd: "Add it",
    secretChange: "Change",
    secretUnlock: "Unlock",
    secretReview: "Review",
    secretWaiting: (p: { origin: string }) =>
      `It does not leave for ${p.origin} until I accept that address in the vault.`,
    "secretProblem.missing": "The bridge finds no such secret.",
    "secretProblem.refused": "The bridge refuses my credentials.",
    "secretProblem.unreachable": "The bridge does not answer.",
    "secretProblem.unusable": "What the bridge gives cannot be used.",
    "secretProblem.unknown-type": "The project no longer lists the plugin this bridge comes from.",
    "trust.title": ({ count }: { count: number }, f: Formatters) =>
      `${f.plural(count, { one: "Trust this site", other: "Trust these sites" })}?`,
    "trust.body": ({ origins }: { origins: string }) =>
      `Claude will click and type on ${origins} without asking me, even while nobody is there.`,
    "trust.confirm": "Trust",
    testConnection: "Test connection",
    saveAndTest: "Save and test",
    fixedOn: "On",
    fixedOff: "Off",
    fixedEmpty: "None",
  },
})
