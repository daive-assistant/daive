import { defineMessages, type Formatters } from "@daive/sdk/i18n"

/**
 * What scripts say, wherever it is said: the issues of a script (by field), what is wrong with what
 * a script returned, how a run of a script ended, the guards that keep a script from starting, the
 * refusals of `ScriptRpcs` and the starters' names. What a model reads is English in the code,
 * never here.
 */
export const ScriptMessages = defineMessages("scripts", {
  en: {
    kind: "Script",
    kindPlural: "Scripts",

    // Issues of a script, each with the field it is about (`at`).
    "issue.nameInvalid":
      "The name takes lower case letters, digits and dashes, and starts with a letter or a digit.",
    "issue.descriptionEmpty": "One sentence says what the script does.",
    "issue.outputFile": "A script does not give a file as an output: pick another type.",
    "issue.writeUnknown": (p: { id: string }) =>
      `It declares the write ${p.id}, which no plugin of this project offers.`,
    "issue.writeReads": (p: { id: string }) =>
      `${p.id} does not write: only a function that writes is declared here.`,
    "issue.writeCall": (p: { write: string }) =>
      `${p.write} is not a request it may declare: write a method and a whole address without a query, as in POST https://api.acme.com/deploys.`,
    "issue.writeNoSecret": (p: { write: string }) =>
      `It declares the request ${p.write}, but no secret: Daive only holds the requests that use one.`,
    "issue.secretName": (p: { name: string }) =>
      `${p.name} cannot be a secret's name: capital letters, digits and _, starting with a letter.`,
    "issue.noProgram": (p: { file: string }) => `The file ${p.file} is missing.`,
    "issue.link": (p: { path: string }) =>
      `${p.path} is a link: the folder holds its own files, so that what runs is what I approved.`,
    "issue.variablesWhole":
      "Import variables by their names from daive:variables, as in import { name }, so that Daive knows which the script uses.",
    "issue.packages": (p: { path: string }) =>
      `${p.path} holds packages: install them in the project, whose node_modules a script uses.`,
    /** `reason`: a nested Text, or the parser's words as a literal. */
    "issue.fileUnreadable": (p: { reason: string }) => `script.json cannot be read: ${p.reason}`,
    "issue.fileMissing": "the file is missing.",
    "issue.fileNotObject": "it is not a JSON object.",
    "issue.fileNotScript": "it does not describe a script.",

    // What the script returned, read as its declared outputs.
    "output.missing": (p: { name: string }) => `The required output “${p.name}” is missing.`,
    /** `reason`: the issue of the value, a nested Text. */
    "output.invalid": (p: { name: string; reason: string }) =>
      `The output “${p.name}” is invalid: ${p.reason}`,
    /** A `{ target }` output whose text names no target Daive knows. */
    "output.unparsed": (p: { name: string }) =>
      `The output “${p.name}” names no target Daive knows.`,
    "output.tooLarge": (p: { bytes: number }, f: Formatters) =>
      `The outputs of the script are larger than ${f.bytes(p.bytes)}.`,

    // How a run of a script ended.
    "end.exited": (p: { code: number }) => `The script ended with code ${p.code}.`,
    "end.killed": (p: { signal: string }) => `The script was stopped by the signal ${p.signal}.`,
    "end.timedOut": (p: { seconds: number }) =>
      `The script ran past its ${p.seconds} s limit: Daive stopped it.`,
    /** `seconds`: its timeout plus the most its calls to Daive may hold, by the wall clock. */
    "end.pastCeiling": (p: { seconds: number }, f: Formatters) =>
      `The script ran for ${f.duration(p.seconds * 1000)}, the time its calls to Daive waited included: Daive stopped it.`,
    "end.spawnFailed": (p: { reason: string }) => `The script could not start: ${p.reason}`,
    "end.hasIssues": "This script has problems: fix them before launching it.",
    "end.resultTooLarge": (p: { bytes: number }, f: Formatters) =>
      `What the script returns is larger than ${f.bytes(p.bytes)}.`,
    "end.resultUnreadable": "What the script returns cannot be written as JSON.",
    /** `reason`: what the script threw, in its own words. */
    "end.threw": (p: { reason: string }) => `The script threw an error: ${p.reason}`,
    "end.noResult": "The script ended without giving its result.",

    // What keeps a script from starting.
    // The card's title: its facts name the files.
    "guard.changed": (p: { name: string }) =>
      `The script ${p.name} changed since I last ran or saved it.`,
    "guard.unseen": (p: { name: string }) =>
      `I never ran or saved the script ${p.name} on this machine.`,
    "guard.stepChanged": (p: { name: string }) =>
      `The code of the step ${p.name} changed since I last ran it.`,
    "guard.stepUnseen": (p: { name: string }) =>
      `I never ran the code of the step ${p.name} on this machine.`,
    "guard.stepRefused": "Not started: I said no to its code.",
    "guard.waitsAlone":
      "The script's folder, or a variable it uses, was never approved here, or changed: its runs will wait for me.",
    // Its folder is as I approved it, but not a variable of the project it imports.
    "guard.variables": (p: { name: string }) =>
      `The script ${p.name} uses variables that are not as I approved them.`,
    "guard.stepVariables": (p: { name: string }) =>
      `The code of the step ${p.name} uses variables that are not as I approved them.`,
    /** `name`: the variable's; its value stands beside. */
    "guard.variable": (p: { name: string }) => `${p.name} is now`,
    "guard.variablesRefused": "Not started: I said no to the variables it uses.",
    "guard.changedRefused": "Not started: the script changed since I last ran or saved it.",
    "guard.unseenRefused": "Not started: I never ran or saved this script on this machine.",
    "guard.files": "Files",
    /** `label`: what the function does, as its plugin says it (a nested Text). */
    "guard.write": (p: { label: string }) => `Writes without asking me: ${p.label}`,
    "guard.secrets": "Asks for the secrets",
    "guard.byAutomation": "Started by my automation",
    "guard.byPlugin": "Started by a plugin",
    "dryRun.before": "Only writes through Daive are held. The script's own commands run for real.",
    "dryRun.after": "The script's own commands and network calls were not held.",
    "guard.run": "Run it",
    "guard.skip": "Do not run",
    "guard.authorWriting":
      "Not started: Claude is writing in this script now, and I have not seen what it writes. Wait for its turn to end, or stop it, then launch it again.",
    "guard.launchesItself": "A script does not launch itself, not even through another script.",
    "guard.tooDeep": (p: { depth: number }) =>
      `Scripts launch one another ${p.depth} deep at most.`,

    // What a script tells me (`notify` of daive:core).
    // The lines of the Author's calls in a conversation.
    "tool.listScripts": "Reads my scripts",
    "tool.readScript": "Reads a script",
    "tool.readModules": "Reads the modules of a script",
    "tool.checkScript": "Checks the script",

    "notice.message": "Message from a script",
    "notice.messageHelp": "What one of my scripts tells me while it runs.",
    "notice.title": (p: { script: string; title: string }) => `${p.script}: ${p.title}`,

    // Refusals of ScriptRpcs.
    "refused.unknown": (p: { name: string }) => `The script ${p.name} does not exist.`,
    "refused.nameTaken": (p: { name: string }) => `A script is already called ${p.name}.`,
    "refused.draftChanged":
      "The draft changed since the editor showed it (Claude probably wrote in it): look at what changed, then save again.",
    "refused.changedOnDisk":
      "This script changed on disk since I started editing it: reload, or save anyway.",
    "refused.saveRefused": "The script is not saved: fix the problems shown.",
    "refused.writeFailed": (p: { reason: string }) =>
      `Daive could not write the script: ${p.reason}`,
    "refused.testNothing": "A test is of a draft or of one of my scripts: open one first.",
    "refused.testRefused": "This script has problems to fix before I can test it.",
    "refused.authorBusy":
      "Claude is still writing in this script: wait for its turn to end, or stop it, before saving it.",
    /** `path`: the link, from the script's folder, or the folder itself. */
    "refused.authorLink": (p: { path: string }) =>
      `${p.path} is a link: Claude writes only in a folder of the script's own, with no link in it.`,
    "refused.notCopied": (p: { name: string; path: string }) =>
      `${p.name} cannot be copied to be changed elsewhere: ${p.path} is a link or a folder of packages. Change it in its own editor.`,
    "refused.authorNothing": "Claude writes a draft or one of my scripts: open one first.",

    // The starters a new script begins from.
    "starter.blank": "Blank",
    "starter.blankDescription": "Reads the branch it runs on and returns it.",
    "starter.launch": "Launch an action",
    "starter.launchDescription":
      "Launches an action on its target, waits for its run and tells me how it ended.",

    // The pages: the sidebar, the list's header, the editor's titles.
    nav: "Scripts",
    "page.title": "Scripts",
    "page.description":
      "Small programs that tie things together: I launch them by hand, on a target, on a workspace or on their own.",
    "page.new": "New script",
    "page.editor": "Script editor",

    // The list.
    "list.label": "My scripts",
    "list.search": "Name, description, input",
    "list.searchLabel": "Search scripts",
    "list.filters": "Filter scripts",
    "list.all": "All",
    "list.problems": "Problems",
    "list.byHand": "By hand, on a workspace",
    "list.workspace": "Workspace",
    "list.byHandAnywhere": "By hand, in no workspace",
    "list.noWorkspace": "No workspace",
    "list.issues": (p: { count: number }, f: Formatters) =>
      f.plural(p.count, { one: `${p.count} problem`, other: `${p.count} problems` }),
    "list.fixFirst": "Its problems are to fix before it is launched.",
    /** `kinds`: the kinds of target it launches from, joined. */
    "list.fromTargetOnly": (p: { kinds: string }) =>
      `It launches from a target (${p.kinds}): I open it from the target's menu.`,
    "list.moreActions": (p: { name: string }) => `More actions on ${p.name}`,
    "list.editOf": (p: { name: string }) => `Edit ${p.name}`,
    "list.editWithClaudeOf": (p: { name: string }) => `Change ${p.name} with Claude`,
    "list.launchOf": (p: { name: string }) => `Launch ${p.name}`,
    "list.count": (p: { count: number }, f: Formatters) =>
      f.plural(p.count, { one: `${p.count} script`, other: `${p.count} scripts` }),
    "list.countOf": (p: { shown: number; total: number }, f: Formatters) =>
      p.shown === 0
        ? `no script of ${p.total}`
        : f.plural(p.total, {
            one: `${p.shown} of ${p.total} script`,
            other: `${p.shown} of ${p.total} scripts`,
          }),
    "list.noMatch": "No script matches my search.",
    "list.noMatchDescription":
      "The search reads the name, the title, the description, the inputs, the outputs and the kinds of target.",
    "list.showAll": "Show all",
    "list.errorTitle": "The scripts could not be read",
    "empty.title": "No script yet",
    "empty.description":
      "A script ties things together: it reads targets, calls the plugins' functions and launches agents.",

    "menu.edit": "Edit",
    "menu.launch": "Launch",
    "menu.duplicate": "Duplicate",
    "menu.delete": "Delete",
    "delete.title": (p: { name: string }) => `Delete the script ${p.name}?`,
    "delete.description": "Its folder and its code are deleted. Its past runs stay in the history.",
    "delete.confirm": "Delete",
    "delete.done": (p: { name: string }) => `Script ${p.name} deleted`,

    // How a field type reads.
    /** `name (type)`, in a row of the list. */
    "type.field": (p: { name: string; type: string }) => `${p.name} (${p.type})`,

    // The editor: its states and its bar.
    "editor.newTitle": "New script",
    "editor.save": "Save",
    "editor.create": "Create the script",
    "editor.saved": (p: { name: string }) => `Script ${p.name} saved`,
    "editor.launchNeedsSave": "Save it without problems before launching it.",
    "editor.launchWhileWriting":
      "Claude is still writing in this script: launch it once its turn ends, or stop it.",
    "editor.test": "Test",
    "editor.testHelp":
      "Test runs what the editor shows without saving it, on example data: a real run, where every write asks me, and that approves nothing.",
    "editor.testExample": "Test with example data",
    "editor.testExampleHelp":
      "On a made-up target: what it reads of it is made up too. Every write asks me.",
    "editor.testTarget": "Test on a real target",
    "editor.testTargetHelp": "I pick one, as at a launch. Every write asks me.",
    "editor.reload": "Reload",
    "editor.saveAnyway": "Save anyway",
    "editor.stateSaved": "Saved",
    "editor.stateModified": "Modified",
    "editor.stateNotApproved": "Saved, not approved",
    "editor.stateNotApprovable": "Saved, not approved: a write to fix",
    "editor.discardChanges": "Discard my changes",
    "editor.moreActions": "More actions",
    "editor.copyPath": "Copy the folder's path",
    "editor.pathCopied": "Path copied",
    "editor.renameNote": "Saving renames its folder, not what calls it:",
    "editor.notFoundTitle": "Script not found",
    "editor.notFoundDescription": (p: { name: string }) =>
      `The script ${p.name} does not exist, or no longer does.`,
    "editor.scriptGone": "This script no longer exists: its folder was deleted.",
    "editor.backToScripts": "See scripts",
    "editor.loadFailed": "This script could not be read.",
    "editor.issuesTitle": "To fix before saving",
    "editor.unreadableJson":
      "script.json does not read as a script: the editor keeps the last version that did.",
    "editor.shortcutsGroup": "Script editor",
    "editor.shortcutSave": "Save the script",
    "editor.sections": "Parts of the editor",

    // The editor's sections.
    "editor.code": "Code",
    "editor.codeEditor": "The script's code, in TypeScript",
    "editor.identity": "Identity",
    "editor.identityDescription": "The name of its folder, and what it does.",
    "editor.inputsAndOutputs": "Inputs and outputs",
    "editor.ioDescription": "What it asks for at launch, and what it gives back.",
    "editor.launchSection": "Launch",
    "editor.runSection": "Running",
    "editor.runDescription": "What it touches, and the time it has.",
    "editor.files": "Files",

    // Identity and running.
    "editor.name": "Name",
    "editor.nameHelp": "The name of its folder: lower case letters, digits and dashes.",
    "editor.titleLabel": "Title",
    "editor.titleHelp": "Optional: what menus show.",
    "editor.descriptionLabel": "Description",
    "editor.descriptionHelp": "One sentence: what it does.",
    "editor.effects": "Effects",
    "editor.timeout": "Time limit",
    "editor.timeoutHelp": (p: { seconds: number }) =>
      `Past it, Daive stops it. ${p.seconds} s by default.`,
    "editor.seconds": "s",
    "editor.isolated": "Run it apart",
    "editor.isolatedHelp":
      "A home folder of its own, in a temporary folder, and no SSH agent. Not a sandbox: it keeps my rights on my files and my network.",

    // The writes it makes without asking me.
    "editor.writes": "Writes",
    "editor.writesDescription": "What it may write without asking me, once I approved it.",
    "writes.approval":
      "A function that writes asks me before each call, with what it sends. The ones ticked here no longer ask once I save or launch this script: it then makes them alone, also when an automation or a plugin starts it. A change of its folder afterwards waits for my yes before it runs alone, and a test asks for every write.",
    "writes.strays": "Declared writes this Daive does not offer",
    "writes.takeOut": "Take it out",
    /** `names`: the functions, as the code imports them, joined. */
    "writes.undeclared": (p: { count: number; names: string }, f: Formatters) =>
      f.plural(p.count, {
        one: `The code imports ${p.names}, which is not ticked: each of its calls will ask me.`,
        other: `The code imports ${p.names}, which are not ticked: each of their calls will ask me.`,
      }),
    "writes.importedAsks": "The code imports it: each call will ask me",
    "writes.loading": "Reading the functions of the plugins",
    "writes.failed": "The functions of the plugins could not be read.",
    "writes.none": "No function that writes",
    "writes.noneDescription":
      "No plugin of this project offers a function that writes: every call of this script only reads.",

    // Its line in Settings › Permissions.
    "permissions.label": "Scripts",
    "permissions.help":
      "Each write a script makes through a plugin: it asks me every time, or leaves by itself. Auto is written in its script.json, and approved on this machine.",
    "permissions.review":
      "Not as I approved it on this machine: it asks before it starts alone and before each write.",
    "permissions.variables": "It uses variables I have not approved: everything it writes asks me.",
    "permissions.vault": "The vault decides this one, on its own page.",

    "writes.request": "Send this request with a secret",

    // The secrets of mine its requests name.
    "editor.secrets": "Secrets",
    "editor.secretsDescription": "What it may use of my vault, without ever reading a value.",
    "secrets.how":
      "The code names a secret in a header of secrets.fetch, and my vault makes the request: the script never has the value. Its reads leave alone once I approve it on the vault's page; so do the requests declared below. The rest asks me.",
    "secrets.mine": "Secrets of my vault",
    "secrets.goesTo": (p: { places: string }) => `Goes to ${p.places}`,
    "secrets.goesNowhere": "Goes nowhere yet: I accept its addresses on the vault's page",
    "secrets.asks": "Asks me each time",
    "secrets.missing": "Not in my vault",
    "secrets.unread": "The vault is not open: I cannot tell",
    "secrets.add": "Add it to the vault",
    "secrets.open": "Open the vault",
    "secrets.closed": "My vault is not open, so its secrets do not show.",
    "secrets.none": "My vault holds no secret of mine yet.",
    "secrets.declare": "Declare another secret",
    "secrets.declareHelp": "As the vault names it. A colleague's vault holds their own value.",
    "secrets.declareButton": "Declare",
    "secrets.takeOut": (p: { name: string }) => `Take out ${p.name}`,
    "secrets.requests": "Requests that leave without a card",
    "secrets.requestAdd": "Declare a request",
    "secrets.requestsHelp":
      "A method and an address, POST https://api.acme.com/deploys. One part of the path may be *.",
    "secrets.requestsNone": "None: each request that changes something asks me.",
    "secrets.approval": "Approval by the vault",
    "secrets.approved": "My vault approved this script as it is saved.",
    "secrets.asked": "It waits for my yes on the vault's page.",
    "secrets.notApproved":
      "My vault did not approve this script as it is saved: a run asks me once for what it reads, and before each write.",
    "secrets.unsaved": "I save the script first: the vault approves it as it is saved.",
    "secrets.ask": "Ask the vault to approve it",
    "secrets.approve": "Approve it on the vault's page",

    // Inputs and outputs.
    "editor.inputs": "Inputs",
    "editor.example": "Example data",
    "editor.exampleMadeUp": "made up from the types",
    "editor.exampleKept": "mine",
    "editor.exampleHelp":
      "What Test starts with, so that I type nothing. What I write here is kept in script.json, in git: no secret.",
    "editor.exampleReset": "Make them up again",
    "editor.outputs": "Outputs",
    "editor.nameOfInputInvalid":
      "A name takes lower case letters, digits and _, and starts with a letter.",
    "editor.kindMissing": "Pick a kind of target.",

    // Launch: where it launches from, where it runs.
    "editor.launchesFromTitle": "Launches from",
    "editor.launchesFromHelp":
      "Where it launches from, the value each target gives its inputs, and at which stage to offer it first.",
    "editor.targetsHeading": "Targets",
    "editor.targetSentence": (p: { kind: string }) =>
      `Each run works on one ${p.kind}, which prefills its inputs.`,
    "editor.noTargets": "No target: it launches by hand, on a workspace picked at launch.",
    "editor.noInputsToFill": "No input to fill: it launches as it is.",
    "editor.recommendHeading": "Recommendation",
    "editor.recommendHint":
      "On the row of a target at one of these stages, in one of these views or passing one of these filters, a button offers it before the menu. It opens the same launch: nothing starts without me.",
    "editor.noTargetsAnywhere": "No target: it launches by hand, and asks for none.",
    "editor.workspaceHeading": "Workspace",
    "editor.needsNoWorkspace": "It needs no workspace",
    "editor.needsNoWorkspaceHelp":
      "Nothing asks me for one when it starts. It runs in an empty folder of its own, which goes with its run.",
    "editor.placementHeading": "Location",
    "editor.placeHere": "Main folder",
    "editor.placeHereHelp": "The workspace's folder, as it is.",
    "editor.placeIsolated": "Isolated copy",
    "editor.placeIsolatedHelp": "A worktree of its own, named after an input.",
    "editor.placeIsolatedName": "Named after",
    "editor.placeIsolatedNameNone": "The script's name",
    "editor.placeTargetBranch": "Target's branch",
    "editor.placeTargetBranchHelp": "A worktree on the target's branch.",
    "editor.placeTargetBranchNone": "None of its targets has a branch.",
    "editor.placementHint": "The workspace is picked at launch, or follows the target.",

    // How a script runs, told beside the editor.
    "editor.howItRuns": "How it runs",
    "editor.howCwd": "It runs in the folder of the workspace, or of its worktree when it has one.",
    "editor.howCwdAnywhere": "It runs in an empty folder of its own, in no workspace.",
    "editor.howInputs":
      "Its default export receives its inputs (input) and daive, the functions of daive:core.",
    "editor.howOutputs":
      "What it returns ends its run: its declared outputs are read from it, and what it prints goes to the run's log.",
    "editor.howEnv":
      "It sees only the essentials of the environment (PATH, HOME, the language) and the DAIVE_ variables: never a secret nor a plugin's setting. It reaches a plugin through its functions, and a write asks me first, unless script.json declares it and I approved the folder.",
    "editor.howEnd":
      "Past its time limit, Daive stops it with everything it started. An error it throws is a failure.",
    "editor.howRuntime":
      "Daive's own Node runs it where it is: TypeScript without a build, which imports its neighbours.",
    "editor.howTrust":
      "It is my code, run with my rights on my files and my network: an automation or a plugin starts it alone only as I last approved it.",

    // What a save approves beyond script.json and script.ts, beside the save action.
    "approval.others": (p: { count: number }, f: Formatters) =>
      f.plural(p.count, {
        one: `Also approves ${p.count} file`,
        other: `Also approves ${p.count} files`,
      }),
    /** The writes the editor declares, and the other files of the folder (maybe none). */
    "approval.writesAndFiles": (p: { writes: number; files: number }, f: Formatters) => {
      const writes = f.plural(p.writes, {
        one: `${p.writes} write`,
        other: `${p.writes} writes`,
      })
      return p.files === 0
        ? `Approves ${writes}`
        : f.plural(p.files, {
            one: `Approves ${writes} and ${p.files} file`,
            other: `Approves ${writes} and ${p.files} files`,
          })
    },
    "approval.notApprovedShort": "Not approved as it is",
    "approval.changedShort": "Changed on disk",
    "approval.notApproved":
      "This folder changed since I last approved it: saving approves it as it is.",
    /** `files`: script.json, script.ts, those that changed, joined. */
    "approval.notApprovedFiles": (p: { files: string }) =>
      `${p.files} changed on disk since I last approved this folder: saving approves it as it is.`,
    "approval.writesTitle": "Writes without asking me",
    "approval.writesBody":
      "Once saved, the script makes these writes alone, also when an automation or a plugin starts it:",
    "approval.newWrite": "New",
    "approval.notAWrite": "Not a write today",
    "approval.nothingShort": "Saving approves nothing",
    "approval.nothing":
      "A declared write is not one any plugin of this project offers today: while it is there, saving does not approve this script, and it does not start. Once a plugin offers it, its first start asks me, naming that write.",
    "approval.declaredTitle": "Declared writes",
    "approval.newCount": (p: { count: number }) => `${p.count} new`,
    "approval.filesTitle": "Other files",
    "approval.changedCount": (p: { count: number }) => `${p.count} changed`,
    "approval.unseenShort": "Never approved",
    "approval.title": "What saving approves",
    "approval.body":
      "The editor shows script.json and script.ts. Saving also approves the other files of this folder as they are on disk, so that an automation may run them alone:",
    "approval.unseen": "I never ran or saved this script on this machine: every file is new to me.",
    "approval.changed": "New or changed since I last approved the folder",
    "approval.loading": "Reading the other files of this folder",
    "approval.failed": "I could not read which other files saving approves.",
    "approval.retry": "Try again",

    // The checks of the code.
    "editor.diagnosticsNone": "No errors",
    "editor.diagnosticsErrors": (p: { count: number }, f: Formatters) =>
      f.plural(p.count, { one: `${p.count} error`, other: `${p.count} errors` }),
    "editor.diagnosticsWarnings": (p: { count: number }, f: Formatters) =>
      f.plural(p.count, { one: `${p.count} warning`, other: `${p.count} warnings` }),
    "editor.diagnosticsChecking": "Checking",
    "editor.diagnosticsList": "TypeScript errors",
    "editor.diagnosticAt": (p: { line: number; column: number }) =>
      `Line ${p.line}, column ${p.column}`,
    "editor.diagnosticGo": (p: { line: number }) => `Go to line ${p.line}`,

    // The functions explorer.
    "functions.show": "Show the functions",
    "functions.hide": "Hide the functions",
    "functions.title": "Functions",
    "functions.search": "Search a function",
    "functions.searchPlaceholder": "notify, launch, postReview",
    "functions.count": (p: { count: number }, f: Formatters) =>
      f.plural(p.count, { one: `${p.count} function`, other: `${p.count} functions` }),
    "functions.empty": "No function matches.",
    "functions.failed": "The functions could not be read.",
    "functions.hint": "A click inserts the call at the caret, with its import.",
    "functions.insert": (p: { name: string }) => `Insert ${p.name} at the caret`,
    "functions.docs": (p: { name: string }) => `Documentation of ${p.name}`,
    "functions.more": (p: { name: string }) => `Details of ${p.name}`,
    "functions.types": "Types",
    "functions.object": "object",
    "functions.example": "Example",
    "functions.params": "Parameters",
    "functions.deprecated": "deprecated",
    "functions.writes": "asks me first",
    "functions.declared": "declared, does not ask",
    "functions.declaredHelp":
      "It writes, and this script declares it: once I save or launch the script, each call goes without asking me. A test still asks.",
    "functions.storeFields": "Fields",
    "functions.storeNoFields": "No field to narrow a read by.",
    "functions.storeSources": "Sources",
    "functions.storeInsert": (p: { kind: string }) => `Insert a read of ${p.kind}`,
    "functions.writesHelp":
      "It writes: each call shows me what leaves and waits for my yes, unless script.json declares it and I approved the folder.",

    // The file changed on disk while I edit it.
    "conflict.title": "The file changed",
    "conflict.body": "My changes are not saved, and the version on disk is different.",
    "conflict.theirs": "Take the version on disk",
    "conflict.mine": "Keep mine",
    "conflict.showDiff": "Show the differences",
    "conflict.hideDiff": "Hide the differences",
    "conflict.definition": "script.json differs too.",
    "conflict.mineFile": "my version",
    "conflict.theirsFile": "on disk",

    // The draft changed under my changes, while the editor writes it as I type.
    "conflict.draftTitle": "Claude changed the draft",
    "conflict.draftBody":
      "My last changes are not written in it yet, and the draft now says something else.",
    "conflict.draftTheirs": "Take its version",
    "conflict.draftTheirsFile": "in the draft",

    // My drafts of new scripts, and the editor of one.
    "draft.withClaude": "With Claude",
    "draft.copyOf": (p: { name: string }) => `Copy of ${p.name}`,
    "draft.fromStarter": (p: { title: string }) => `Starter: ${p.title}`,
    "draft.createFailed": "The draft could not be created",
    "draft.retry": "Try again",
    "draft.loadFailed": "This draft could not be read.",
    "draft.discard": "Discard the draft",
    "draft.discardTitle": "Discard this draft?",
    "draft.discardBody":
      "Its folder goes, with what Claude wrote in it, and so do my changes. This cannot be undone.",
    "draft.discardConfirm": "Discard",
    "draft.discarded": "Draft discarded",
    "draft.discardFailed": "The draft could not be discarded",
    "draft.goneTitle": "This draft no longer exists",
    "draft.goneDescription": "It was discarded, maybe from another tab.",
    "draft.savedTitle": "This draft is a script now",
    "draft.savedDescription": (p: { name: string }) => `It was saved as the script ${p.name}.`,
    "draft.openScript": "Open the script",
    "draft.notWritten":
      "My last changes could not be written in the draft: the script is not created. Try again.",

    // Claude, docked beside the editor: what it writes waits for me.
    "dock.notApprovedDraft": "What Claude writes is approved only when I create the script.",
    "dock.notApprovedScript":
      "What Claude writes here is not approved until I save or launch the script.",

    // Naming a new script.
    "name.title": "Name the script",
    "name.description": "Its name is its folder's, scripts/<name>, and its runs'.",
    "name.suggested": "Suggested from the title",
    "name.taken": (p: { name: string }) => `A script is already named ${p.name}.`,
    "name.invalid": "Lower case letters, digits and dashes, starting with a letter or a digit.",
    "name.ok": "This name is free.",
    "name.save": "Save under this name",
    "name.cancel": "Cancel",

    // Starting a new script.
    "starter.title": "Start from",

    // A test: a copy of what the editor shows, launched as an action of its own.
    /** `title`: the script's title, or its name. */
    "guard.testByMe": "Only I launch a test of a script, by hand.",
    "test.label": (p: { title: string }) => `Test of ${p.title}`,
    "test.labelNew": "Test of a new script",
    "test.onExample": (p: { test: string }) => `${p.test}, on a made-up target`,
    "test.gone": "This test’s copy was cleared: test the script again from its editor.",

    // Settings › Plugins › Scripts: how the sessions that write a script with me open.
    "settings.author": "Writing with Claude",
    "settings.authorModel": "Model",
    "settings.authorModel.help":
      "New conversations beside the editor start with it; I can change it in each one.",
    "settings.authorEffort": "Effort",
    "settings.authorEffort.help":
      "How much Claude thinks before it answers, for the models that take it.",
    "settings.authorMode": "Permission mode",
    "settings.authorMode.help":
      "What Claude may do without asking me while it writes a script. Auto applies only if it is also my mode in Settings › Sessions; otherwise, Accept edits.",
    "choice.default": "Default",
    "effort.low": "Low",
    "effort.medium": "Medium",
    "effort.high": "High",
    "effort.xhigh": "Very high",
    "effort.max": "Max",
    "mode.default": "Ask me",
    "mode.acceptEdits": "Accept edits",
    "mode.auto": "Auto",

    // Claude, docked beside the editor: it writes the script's folder, the editor follows.
    "author.create": "Create with Claude",
    "author.failed": "Claude could not start.",
    "dock.title": "Claude",
    "dock.subtitleDraft": "It writes this draft, the editor follows",
    "dock.subtitleScript": (p: { name: string }) => `It writes scripts/${p.name}/`,
    "dock.introDraft":
      "Tell me what the script should do, what it starts from and what it gives back: I write its files, you watch the editor fill in, you test it, and you save it when it suits you.",
    "dock.introScript":
      "I can change this script with you: I write its files, the editor follows, and I check what Daive sees in them. What I write is not approved until you save it.",
    "dock.suggestLabel": "A script that labels my merge requests ready for review",
    "dock.suggestCount": "A script that counts my open merge requests",
    "dock.suggestTell": "A script that launches the review agent and tells me how it ended",
    "dock.suggestExplain": "Explain what this script does",
    "dock.suggestWrites": "Which writes does it declare, and why?",
    "dock.suggestCheck": "Check that it is ready to test",
    "dock.placeholder": "Describe what the script should do, or what to change",
  },
})

export default [ScriptMessages]
