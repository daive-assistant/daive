import { defineMessages, type Formatters } from "@daive/sdk/i18n"

/**
 * The sentences of the agents plugin: its pages, its editor, its templates and the issues of an
 * agent file. What a model reads (a template's instructions, a tool's description) is English in
 * the code, never here.
 */
export const AgentMessages = defineMessages("agents", {
  en: {
    nav: "Agents",
    kind: "Agent",
    kindPlural: "Agents",
    "page.title": "Agents",
    "page.description": "Instructions for Claude, ready to launch on my targets.",
    "page.fromTemplate": "Start from a template",
    "page.new": "New agent",
    "page.write": "Write with Claude",
    "page.resume": "Resume the draft",
    "page.resumeTitle": "Resume the agent I started",

    "list.search": "Name, instructions, input",
    "list.searchLabel": "Search agents",
    "list.kindsLabel": "Filter by kind of target",
    "list.anywhere": "Workspace",
    "list.withIssues": (p: { count: number }) => `With problems (${p.count})`,
    "list.agent": "Agent",
    "list.appliesTo": "Applies to",
    "list.model": "Model",
    "list.runs": "Runs",
    "list.defaultModel": "Default",
    "list.actionsOf": (p: { name: string }) => `Actions of ${p.name}`,
    "list.details": (p: { name: string }) => `Details of ${p.name}`,
    "list.issues": (p: { count: number }, f: Formatters) =>
      f.plural(p.count, { one: `${p.count} problem`, other: `${p.count} problems` }),
    "list.runCount": (p: { count: number }, f: Formatters) =>
      f.plural(p.count, { one: `${p.count} run`, other: `${p.count} runs` }),
    "list.lastRuns": "Last runs",
    "list.noRuns": "Not launched yet.",
    "list.file": "File",
    "list.unreadable": "This file is not an agent.",
    "list.noMatch": "No agent matches my search.",
    "list.clearFilters": "Clear filters",
    "list.errorTitle": "The agents could not be read",
    "list.runsUnavailable": "Runs are not available.",
    "list.noAgentRow": "No agent",
    "list.expand": "Expand",
    "list.all": "All",
    "list.problems": "Problems",
    "list.count": (p: { count: number }, f: Formatters) =>
      f.plural(p.count, { one: `${p.count} agent`, other: `${p.count} agents` }),
    "list.countOf": (p: { shown: number; total: number }, f: Formatters) =>
      p.shown === 0
        ? `no agent of ${p.total}`
        : f.plural(p.total, {
            one: `${p.shown} of ${p.total} agent`,
            other: `${p.shown} of ${p.total} agents`,
          }),
    "list.draft": "Draft",
    "list.editWithClaude": "Change with Claude",
    "list.editWithClaudeOf": (p: { name: string }) => `Change ${p.name} with Claude`,
    "list.editOf": (p: { name: string }) => `Edit ${p.name}`,
    "list.none": "None",
    "list.okRate": (p: { rate: number }, f: Formatters) => `${f.percent(p.rate)} OK`,
    "list.okTitle": "Share of the ended runs Claude declared OK",
    "list.durationTitle": "Median duration",
    "list.costTitle": "Mean cost estimated by Claude Code (indicative)",
    "list.showAll": "Show all",
    "list.runsUnreadable": "The runs could not be read: the figures are missing.",
    "list.seeAll": "See all",
    "list.brokenTile": "Unreadable file",

    "menu.edit": "Edit",
    "menu.launch": "Launch",
    "menu.launchOf": (p: { name: string }) => `Launch ${p.name}`,
    "menu.cannotLaunch": "Its problems are to fix before it is launched.",
    "menu.duplicate": "Duplicate",
    "menu.delete": "Delete",
    "menu.runs": "See runs",
    "delete.title": (p: { name: string }) => `Delete the agent ${p.name}?`,
    "delete.description": "Its file is deleted. Its past runs stay in the history.",
    "delete.confirm": "Delete",
    "delete.confirmShort": "Delete?",
    "delete.done": (p: { name: string }) => `Agent ${p.name} deleted`,
    "delete.again": (p: { file: string }) =>
      `A second click deletes ${p.file}. Its past runs stay.`,
    "empty.title": "Start from a template",
    "empty.description": "An agent is instructions for Claude, ready to launch on a target.",
    "empty.fromScratch": "or write an agent from scratch",

    "details.inputs": "Inputs",
    "details.where": "Where",
    "details.claude": "Claude",
    "details.tools": "Operations",
    "details.instructions": "Instructions",
    "details.file": "File",
    "details.runs": "Runs",
    "details.targets": "Targets",
    "details.model": "Model",
    "details.typed": "typed at launch",
    "details.medianDuration": (p: { duration: string }) => `median duration ${p.duration}`,
    "details.meanCost": (p: { cost: string }) => `mean cost ${p.cost}`,
    "details.lastOf": (p: { shown: number; total: number }) => `The last ${p.shown} of ${p.total}.`,
    "details.limit": "Out of turns",

    "templates.title": "Agent templates",
    "templates.description":
      "Agents ready to copy. The one I make from a template is mine: I change it as I like.",
    "templates.use": "Use this template",
    "templates.appliesTo": "Applies to",
    "templates.recommendedAt": "Recommended at",
    "templates.gallery": "Templates",
    "templates.none": "No template fits this project",
    "templates.noneDescription":
      "Each template needs what a plugin this project does not list brings.",
    "templates.errorTitle": "The templates could not be matched to this project",

    "autonomy.ask": "Ask me",
    "autonomy.askHelp": "Claude asks me before it edits a file or runs a command.",
    "autonomy.auto": "Auto",
    "autonomy.autoHelp": "Claude acts without asking me, except for what must be confirmed.",
    "autonomy.plan": "Plan first",
    "autonomy.planHelp":
      "Claude proposes a plan and waits for my approval before touching anything.",
    "autonomy.outsideNote": "A write to the outside always asks me, whatever the autonomy.",
    "autonomy.aloneNote":
      "Launched by an automation that acts alone, it gets my default mode at most, whatever its autonomy.",

    "effort.low": "Low",
    "effort.medium": "Medium",
    "effort.high": "High",
    "effort.xhigh": "Very high",
    "effort.max": "Maximum",
    "effort.default": "Default",
    "effort.defaultHelp": "The effort of my Claude Code settings, or the model's.",
    "effort.lowHelp": "Thinks little: fast and frugal, for a simple, well-scoped task.",
    "effort.mediumHelp": "A balance between speed and depth.",
    "effort.highHelp": "Thinks more: for code or a demanding review.",
    "effort.xhighHelp": "Very deep thinking, slower and costlier.",
    "effort.maxHelp": "As much thinking as possible: the slowest and the most expensive.",

    "effects.readHelp": "It changes nothing: it reads and answers me.",
    "effects.localHelp": "It edits files and commits in its folder.",
    "effects.externalHelp": "It pushes a branch or publishes something.",

    "model.default": "Default",
    "model.defaultHelp": "The one of my Claude Code settings.",
    "model.opusHelp": "The most capable.",
    "model.sonnetHelp": "Fast and capable.",
    "model.haikuHelp": "The fastest.",
    "model.other": "Other",
    "model.fullId": "A full model id.",
    "model.id": "Model id",

    "editor.newTitle": "New agent",
    "editor.essential": "Essentials",
    "editor.advanced": "Advanced",
    "editor.save": "Save",
    "editor.saved": "Agent saved",
    "editor.discard": "Discard my changes",
    "editor.issues": (p: { count: number }, f: Formatters) =>
      f.plural(p.count, {
        one: `${p.count} problem to fix before saving`,
        other: `${p.count} problems to fix before saving`,
      }),
    "editor.notFound": "This agent does not exist",
    "editor.notFoundDescription": "It may have been deleted or renamed.",
    "editor.back": "See agents",
    "editor.unknownTemplate": "This template does not exist: starting from an empty agent.",
    "editor.file": "The file is the source of truth",
    "editor.loading": "Loading the agent",
    "editor.copyOf": (p: { label: string }) => `${p.label} (copy)`,
    "editor.environment": "Problems of my setup",
    "editor.create": "Create the agent",
    "editor.idleHint": "A title and instructions are enough.",
    "editor.fileIs": "Its file:",
    "editor.stale":
      "This agent changed since I started changing it, maybe by Claude: saving will replace those changes.",
    "editor.reload": "Reload",
    "editor.keepMine": "Keep mine",
    "editor.draftKept": "I resume the draft I started.",
    "editor.draftReplaceTemplate": (p: { label: string }) =>
      `Start from the template “${p.label}” instead`,
    "editor.draftReplaceCopy": (p: { label: string }) =>
      `Start from a copy of “${p.label}” instead`,
    "editor.renamed": "Saving renames its file; its past runs keep the old name.",
    "editor.deleteFile": "Delete the file",
    "editor.brokenDescription": "The form cannot open it until it is fixed by hand.",

    "step.launch": "Launch",
    "step.launchDescription": "What it is launched on, what it asks then, and where it works.",
    "step.resultDescription": "What it gives back, and how Daive checks it.",
    "step.session": "Session",
    "step.sessionDescription": "What its session hears about, and the model it runs on.",
    "step.rights": "What it may do",
    "step.rightsDescription": "Alone, through plugins, and how far.",
    "step.review": "Review",
    "step.reviewDescription": "What a launch does with it, and the file it is kept in.",

    "section.identity": "Identity",
    "section.identityDescription": "Its name in the menus, and the key of its file.",
    "section.inputs": "Inputs",
    "section.inputsDescription":
      "The values given at launch, which {{ name }} inserts in the instructions.",
    "section.targets": "Targets",
    "section.targetsDescription": "Where to launch it from, and the value each gives its inputs.",
    "section.recommend": "Recommendation",
    "section.recommendDescription":
      "The stages of a target, the views or the filters where it is the next thing to do.",
    "section.placement": "Placement",
    "section.placementDescription": "The folder its session works in.",
    "section.instructions": "Instructions",
    "section.instructionsDescription": "What Claude reads when the session starts.",
    "section.output": "Output",
    "section.outputDescription": "What the agent gives back at the end: fields or a text.",
    "section.checks": "Checks",
    "section.checksDescription":
      "Commands Daive runs in the run’s folder once Claude says it is done.",
    "section.events": "When something happens",
    "section.eventsDescription":
      "While one of its sessions is active, Claude hears about these events on what it works on.",
    "section.model": "Model and effort",
    "section.modelDescription": "The session's model, and how hard it thinks.",
    "permissions.label": "Agents",
    "permissions.help":
      "What Claude does in the sessions of each agent: its edits and its commands. A write to the outside always asks me.",
    "permissions.item": "Edit files and run commands",
    "section.autonomy": "Autonomy",
    "section.autonomyDescription": "What Claude does without asking me.",
    "section.tools": "What Claude can call",
    "section.toolsDescription":
      "What its sessions can do through plugins, such as reading a merge request.",
    "section.limits": "Limits",
    "section.limitsResult": "Limits",
    "section.limitsDescription": "How far each answer may go, and what it may touch.",
    "section.result": "Result",
    "section.effects": "Effects",

    "field.label": "Title",
    "field.labelHelp": "As it shows in menus.",
    "field.labelPlaceholder": "Fix the CI",
    "field.name": "Name",
    "field.nameHelp": "The name of its file and of its runs: lower case, digits and dashes.",
    "field.key": "Key",
    "field.keyFollows": "follows the title",
    "field.description": "What it does",
    "field.descriptionHelp": "One sentence, shown in menus and before launching it.",
    "field.descriptionPlaceholder": "Finds why the pipeline failed, fixes it and pushes.",
    "field.instructions": "Instructions",
    "field.instructionsHelp":
      "What Claude reads. An input between double braces is replaced by its value at launch, and text from elsewhere is fenced.",
    "field.insertInput": "Insert an input",
    "field.appliesTo": "Applies to",
    "field.appliesToPlaceholder": "Choose kinds of target",
    "field.appliesToEmpty": "Nowhere: launched on a workspace",
    "field.recommendAt": "Recommended at",
    "field.recommendAtHelp": "The stages of the target where it is offered first.",
    "field.recommendAtNone": "The chosen kinds have no stage.",
    "field.model": "Model",
    "field.effort": "Effort",

    "inputs.addShort": "Add",
    "inputs.newInput": "New input",
    "inputs.problem.invalid": "An input: lower case, digits and _, starting with a letter.",
    "inputs.problem.exists": "This input already exists.",
    "inputs.problem.reserved": "daive_ is reserved for Daive.",
    "inputs.unused": "unused",
    "inputs.unusedTitle": "The instructions do not use it.",
    "inputs.typedAtLaunch": "typed at launch",
    "inputs.undeclared": "Used without being declared:",
    "inputs.declare": "Declare",

    "targets.sentence": (p: { kind: string }) =>
      `Each run works on one ${p.kind}, which prefills its inputs.`,
    "targets.itself": "The target itself",
    "targets.untrusted": "quoted as untrusted",
    "targets.team": "written by the team",
    "targets.noInputs": "No input to fill: it launches as it is.",
    "targets.none": "No target: it launches on a workspace, picked at launch.",
    "subscription.offered": (p: { kinds: string }) => `Offered as a subagent on ${p.kinds}.`,
    "subscription.notOffered": (p: { name: string }) =>
      `Not offered as a subagent: the input ${p.name} has no source.`,
    "subscription.anyKind": "anything",
    "subscription.nextRuns":
      "Changes reach its next runs; open sessions keep what they started with.",
    "subscription.when": "When",
    "subscription.whenOf": (p: { n: number }) => `Event ${p.n}`,
    "subscription.onKind": (p: { kind: string }) => `on its ${p.kind}`,
    "subscription.where": "Only if",
    "subscription.wherePlaceholder": "Every one",
    "subscription.noField": "This event has no field to filter on.",
    "subscription.fields": (p: { fields: string }) => `It can filter on ${p.fields}.`,
    "subscription.say": "Tell Claude",
    "subscription.insert": "Insert",
    "subscription.offer": "Offer",
    "subscription.noOffer": "No agent",
    "subscription.add": "Add an event",
    "subscription.remove": "Remove",
    "subscription.removeOf": (p: { event: string }) => `Remove “${p.event}”`,
    "subscription.count": (p: { count: number; max: number }) => `${p.count} of ${p.max}`,
    "subscription.none": "It hears nothing: Claude learns only what it reads itself.",
    "subscription.noBinding": "Bind it to a kind of target first: events happen to targets.",
    "subscription.noKinds": (p: { kinds: string }) => `No plugin tells events about ${p.kinds}.`,
    "subscription.failed": "Daive could not list the events.",
    "subscription.unknownEvent": "An event no plugin tells now",
    "subscription.off": "This event is not listened to.",

    "rehearsal.title": "In the last 30 days",
    "rehearsal.count": (p: { count: number; runs: number; total: number }, f: Formatters) =>
      `${f.plural(p.count, { one: "Once", other: `${p.count} times` })}, on ${p.runs} of its ${f.plural(
        p.total,
        { one: "1 run", other: `${p.total} runs` },
      )}.`,
    "rehearsal.wakes": (p: { count: number }, f: Formatters) =>
      f.plural(p.count, {
        one: "It would have woken Claude for a turn.",
        other: "Each one would have woken Claude for a turn.",
      }),
    "rehearsal.filtered": (p: { matched: number; passed: number }, f: Formatters) =>
      `${f.plural(p.matched, { one: "1 happened", other: `${p.matched} happened` })}, ${p.passed} passed “Only if”.`,
    "rehearsal.unreadFilter": "Counted by its name alone: its “Only if” does not read.",
    "rehearsal.none": "Nothing like this happened while it ran.",
    "rehearsal.elsewhere": (p: { kind: string }) => `The last one on any ${p.kind}:`,
    "rehearsal.never": "It has not run yet.",
    "rehearsal.empty": "Nothing like this happened in the last 30 days.",
    "rehearsal.loading": "Reading the last 30 days",
    "rehearsal.failed": "Daive could not read the journal.",
    "rehearsal.retry": "Try again",
    "rehearsal.capped": (p: { count: number }) => `Counted on the last ${p.count} of them.`,
    "rehearsal.read": "What Claude would have read",

    "recommend.hint":
      "On the row of a target at one of these stages, in one of these views or passing one of these filters, a button offers it before the menu. It opens the same launch: nothing starts without me.",

    "placement.here": "Main folder",
    "placement.hereHelp": "The workspace's folder, as it is.",
    "placement.isolated": "Isolated copy",
    "placement.isolatedHelp": "A separate worktree, named after an input.",
    "placement.isolatedName": "Named after",
    "placement.isolatedNameNone": "The agent's name",
    "placement.targetBranch": "Target's branch",
    "placement.targetBranchHelp": "A worktree on the target's branch.",
    "placement.targetBranchNone": "None of its targets has a branch.",
    "placement.hint": "The workspace is picked at launch, or follows the target.",

    "instructions.insert": "Insert",
    "instructions.variable": "Variable",
    "instructions.insertOf": (p: { name: string }) => `Insert ${p.name} in the instructions`,
    "instructions.file": "instructions",
    "instructions.hint": "Markdown · {{ input }}",
    "instructions.placeholder":
      "The task, as I would tell Claude in the terminal.\n\ne.g. Review the merge request {{ mr }} and point out the risks, without changing anything.",
    "instructions.counts": (p: { words: number; characters: number }, f: Formatters) =>
      `${f.plural(p.words, { one: `${p.words} word`, other: `${p.words} words` })} · ${f.plural(
        p.characters,
        { one: `${p.characters} character`, other: `${p.characters} characters` },
      )}`,
    "instructions.untrusted":
      "Text from elsewhere (a description, threads) is fenced in it and quoted as untrusted.",
    "instructions.undeclared": (p: { count: number }, f: Formatters) =>
      f.plural(p.count, {
        one: `${p.count} undeclared input:`,
        other: `${p.count} undeclared inputs:`,
      }),

    "limits.turns": "Turns per answer",
    "limits.turnsHelp":
      "Beyond it, Claude stops in the middle of its work. Cost is shown, not limited.",
    "limits.turnsPlaceholder": "none",
    "limits.unit": "turns",

    "result.standard": "Standard verdict: OK, Blocked, Failed, with a summary and a link.",
    "result.custom": (p: { count: number }, f: Formatters) =>
      f.plural(p.count, {
        one: `Plus ${p.count} field set in the file.`,
        other: `Plus ${p.count} fields set in the file.`,
      }),
    "result.notice":
      "At the end of each answer, Claude declares a verdict: OK, Blocked or Failed, with a summary and a link. Daive shows it, and never uses it to allow anything.",

    "tools.placeholder": "Choose operations",
    "tools.none": "None: its sessions have only Claude Code's tools.",
    "tools.add": "Add",
    "tools.other": "Another operation",
    "tools.asks": "asks me",
    "tools.operations": "Operations",
    "tools.remove": (p: { name: string }) => `Remove ${p.name}`,

    "preview.title": "What will run",
    "preview.session": (p: { model: string }) => `A Claude Code session, model ${p.model}`,
    "preview.where": "In",
    "preview.autonomy": "Autonomy",
    "preview.turns": (p: { count: number }, f: Formatters) =>
      f.plural(p.count, {
        one: `At most ${p.count} turn per answer`,
        other: `At most ${p.count} turns per answer`,
      }),
    "preview.noLimit": "No turn limit",
    "preview.tools": "Operations",
    "preview.result": "Then it declares its verdict: OK, Blocked or Failed.",
    "preview.instructions": "Instructions",
    "preview.missing": "Agent not found.",
    "preview.reads": "What Claude will read",
    "preview.showAll": "See all",
    "preview.showLess": "Show less",

    "launch.title": "At launch",
    "launch.from": (p: { kinds: string }) => `From: ${p.kinds}.`,
    "launch.allFilled": "All prefilled.",
    "launch.typed": (p: { names: string }) => `To type: ${p.names}.`,
    "launch.noInputs": "None to give.",
    "launch.where": "Where",
    "launch.whereHere": "Main folder.",
    "launch.whereIsolated": (p: { name: string }) => `Isolated copy named after ${p.name}.`,
    "launch.whereIsolatedAgent": "Isolated copy named after the agent.",
    "launch.whereTargetBranch": "The target's branch, in a worktree.",
    "launch.workspaceTarget": "Workspace: the target's.",
    "launch.workspacePicked": "Workspace: picked at launch.",
    "launch.session": "Claude Code",
    "launch.verdict": "A verdict: OK, Blocked or Failed.",
    "launch.fields": (p: { count: number }, f: Formatters) =>
      f.plural(p.count, { one: `And ${p.count} field.`, other: `And ${p.count} fields.` }),

    "tag.ask": "asks me",
    "tag.auto": "acts alone",
    "tag.plan": "plans first",
    "tag.effort": (p: { level: string }) => `${p.level.toLowerCase()} effort`,
    "tag.defaultModel": "default model",
    "tag.turns": (p: { count: number }) => `≤ ${p.count} turns`,
    "tag.operations": (p: { count: number }, f: Formatters) =>
      f.plural(p.count, { one: `${p.count} operation`, other: `${p.count} operations` }),
    "tag.read": "reads only",
    "tag.local": "changes files",
    "tag.external": "writes outside",
    "tag.verdict": "returns a verdict",

    "file.created": "created",
    "file.changed": "changed",
    "file.unchanged": "unchanged",
    "file.renamedFrom": (p: { name: string }) => `renamed from ${p.name}`,
    "file.unnamed": "The title gives it its key.",

    "docs.identity.1": "The title is what the menus and the launch show.",
    "docs.identity.2": "The key names its file agents/<key>.json and its runs.",
    "docs.identity.3":
      "Renaming keeps its past runs under the old key. The file is the truth: a change by hand is read at once.",
    "docs.inputs.1":
      "An input is a value given at each launch: {{ name }} puts it in the instructions.",
    "docs.inputs.2": "A target can fill it (Targets section): otherwise the launch asks for it.",
    "docs.inputs.3": "Its type decides the field of the launch: a branch, a link, a long text.",
    "docs.targets.1": "A target offers the agent in its Actions menu, and in the next step button.",
    "docs.targets.2": "Each input can take a field of the target: the launch prefills it.",
    "docs.targets.3":
      "Text from elsewhere (descriptions, threads, job logs) is quoted as untrusted.",
    "docs.recommend.1": "At these stages, a button offers the agent first.",
    "docs.recommend.2": "It opens the same launch: nothing starts without me.",
    "docs.placement.1": "Main folder: the workspace's folder, as it is.",
    "docs.placement.2":
      "Isolated copy or target's branch: Daive makes a separate worktree, which I find in Workspaces.",
    "docs.instructions.1":
      "I write them as to Claude in the terminal: the task, the expected result, where to publish.",
    "docs.instructions.2":
      "The session has my Claude Code settings, skills and plugins. I can answer it during the run.",
    "docs.model.1": "Default: the model and effort of my Claude Code settings.",
    "docs.model.2":
      "An alias follows the latest version; a full id pins it. More effort is slower and costlier.",
    "docs.autonomy.1": "Ask me: Claude asks before editing or running a command.",
    "docs.autonomy.2":
      "Auto: it acts, except what must be confirmed. Plan first: it proposes a plan.",
    "docs.autonomy.3": "Every write to the outside asks me, whatever the autonomy.",
    "docs.autonomy.4":
      "An automation that acts alone gives it my default mode at most: it never runs a command without me on its own.",
    "docs.tools.1": "What plugins let its sessions do, such as reading a merge request.",
    "docs.tools.2": "A write always asks me.",
    "docs.limits.1":
      "Turns cut an answer in the middle of its work: a worktree may stay half changed. I set them well above the need.",
    "docs.limits.2":
      "Cost is shown, never limited. The verdict is Claude's declaration, never checked.",
    "docs.output.1":
      "Claude declares its output with its verdict. Without valid data, Daive asks it again twice, then the run fails.",

    "docs.checks.1":
      "The commands decide, not Claude's verdict: one that does not exit with 0 fails the run.",
    "docs.checks.2":
      "When one fails, Claude gets what it printed and one turn to repair; then the commands decide.",
    "docs.checks.3":
      "What I approve is the command in that workspace, not the code it runs. A run I did not launch asks me first.",

    "docs.events.1":
      "Only events on what its run works on reach Claude, never what Daive did itself. They gather for two seconds; while its run is under way, they wait for its end.",
    "docs.events.2":
      "Changes reach its next runs; open sessions keep what they started with. A subscription with a problem is left out, and the agent still runs.",

    "checks.none": "No checks: Claude's verdict is not checked.",
    "checks.list": "Checks",
    "checks.add": "Add a check",
    "checks.count": (p: { n: number; max: number }) => `${p.n} of ${p.max}`,
    "checks.name": "Name",
    "checks.nameOf": (p: { n: number }) => `Name of check ${p.n}`,
    "checks.run": "Command",
    "checks.runOf": (p: { name: string }) => `Command of ${p.name}`,
    "checks.runPlaceholder": "pnpm test",
    "checks.timeoutOf": (p: { name: string }) => `Seconds before ${p.name} is stopped`,
    "checks.timeoutUnit": "s",
    "checks.remove": (p: { name: string }) => `Remove the check ${p.name}`,
    "checks.unnamed": "unnamed",
    "checks.repair": "Give the work back once when a check fails",
    "checks.repairHelp":
      "Claude gets what the failed commands printed, and one turn to fix the cause.",
    "checks.notSandbox":
      "They run in my own shell, with my rights, on the code Claude just wrote. Not a sandbox.",

    "issue.nameEmpty": "The name is empty.",
    "issue.nameInvalid":
      "The name takes only lower case letters, digits and dashes, and starts with a letter or a digit.",
    "issue.nameTaken": (p: { name: string }) => `An agent already has the name ${p.name}.`,
    "issue.labelEmpty": "The title is empty.",
    "issue.instructionsEmpty": "The instructions are empty.",
    "issue.inputNameInvalid": (p: { name: string }) =>
      `${p.name} cannot name an input: lower case letters, digits and underscores, starting with a letter, without daive_ in front.`,
    "issue.inputDuplicate": (p: { name: string }) => `Two inputs are named ${p.name}.`,
    "issue.inputLabelEmpty": "The input's label is empty.",
    "issue.outputNameInvalid": (p: { name: string }) =>
      `${p.name} cannot name an output field: lower case letters, digits and underscores, starting with a letter.`,
    "issue.outputDuplicate": (p: { name: string }) => `Two output fields are named ${p.name}.`,
    "issue.outputLabelEmpty": "The output field's label is empty.",
    "issue.outputDescriptionEmpty": "I describe what Claude puts in this field.",
    "issue.outputFile": "An output cannot be a file.",
    "issue.unknownInput": (p: { name: string }) =>
      `The instructions use the input ${p.name}, which does not exist.`,
    "issue.turnsInvalid": (p: { min: number; max: number }) =>
      `A whole number of turns, between ${p.min} and ${p.max}.`,
    "issue.modelEmpty": "The model id is empty.",
    "issue.bindingStray": (p: { name: string }) =>
      `A target fills the input ${p.name}, which does not exist.`,
    "issue.placementInput": (p: { name: string }) =>
      `The isolated copy is named after the input ${p.name}, which does not exist.`,
    "issue.kindMissing": (p: { kind: string }) => `No enabled plugin brings ${p.kind} targets.`,
    "issue.operationMissing": (p: { operation: string }) =>
      `No enabled plugin brings the operation ${p.operation}.`,
    "issue.fieldUnknown": (p: { field: string }) => `The target has no field ${p.field}.`,
    "issue.stageUnknown": (p: { stage: string }) => `The stage ${p.stage} does not exist.`,
    "issue.subscriptionsTooMany": (p: { max: number }) =>
      `An agent listens to ${p.max} events at most.`,
    "issue.subscriptionSayEmpty": "I write what Claude reads when it happens.",
    "issue.subscriptionSayTooLong": (p: { max: number }) =>
      `What Claude reads takes ${p.max} characters at most.`,
    "issue.subscriptionDuplicate": (p: { on: string }) =>
      `Two subscriptions listen to ${p.on} and offer the same agent.`,
    "issue.subscriptionEventUnknown": (p: { on: string }) =>
      `No enabled plugin declares the event ${p.on}.`,
    "issue.subscriptionEventUnbound": (p: { on: string }) =>
      `The event ${p.on} is not about a kind of target this agent is bound to.`,
    "issue.subscriptionPlaceholder": (p: { name: string }) => `The event has no field ${p.name}.`,
    "issue.subscriptionFilter": "The filter cannot be read.",
    "issue.subscriptionOfferUnknown": (p: { name: string }) => `There is no agent ${p.name}.`,
    "issue.subscriptionOfferSelf": "An agent cannot offer itself.",
    "issue.subscriptionOfferUnbound": (p: { name: string }) =>
      `The agent ${p.name} is not bound to the kind of target of this event.`,
    "issue.unreadable": (p: { reason: string }) => `This file is not an agent: ${p.reason}`,
    "issue.fileName": (p: { name: string }) =>
      `The file has the name ${p.name}, not the one written inside.`,

    "refused.invalid": "This agent has problems to fix before it is saved.",
    "refused.changed":
      "This agent's file changed since I opened it. Reload the page to see its version.",
    "refused.unknown": (p: { name: string }) => `There is no agent ${p.name}.`,
    "refused.authorBusy":
      "Claude is still writing in this agent: wait for its turn to end, or stop it, before renaming it.",
    "refused.write": (p: { reason: string }) =>
      `The agent's file could not be written: ${p.reason}`,

    "run.missing": (p: { name: string }) => `The agent ${p.name} no longer exists.`,
    "run.invalid": (p: { name: string }) =>
      `The agent ${p.name} has problems to fix before it is launched.`,
    "run.blocked": "The agent is blocked and waits for my answer.",
    "run.limit": "The agent reached its turn limit.",
    "run.asleep": "The agent sleeps until what it waits for happens, or its deadline.",
    "run.outputInvalid": (p: { name: string; reason: string }) =>
      `The value Claude declared for the output ${p.name} does not fit its type. ${p.reason}`,
    "run.outputNoTarget": (p: { name: string }) =>
      `The output ${p.name} Claude declared names no target Daive knows.`,
    "run.failed": (p: { reason: string }) => `Claude Code failed: ${p.reason}`,
    "run.noSession": "This run has no session to follow.",
    "run.sessionLost": "This run's session no longer exists.",

    "template.review.label": "Review a merge request",
    "template.review.description":
      "Reads the merge request, writes me a review, and posts it only once I approve each comment.",
    "template.fixCi.label": "Fix the CI",
    "template.fixCi.description":
      "Finds why the pipeline failed, fixes it on the branch and pushes.",
    "template.threads.label": "Address threads",
    "template.threads.description":
      "Handles the unresolved threads I pick: changes the code or drafts an answer.",
    "template.reviewPr.label": "Review a pull request",
    "template.reviewPr.description":
      "Reads the pull request, writes me a review, and posts it only once I approve each comment.",
    "template.fixChecks.label": "Fix the checks",
    "template.fixChecks.description":
      "Finds why the checks of the pull request failed, fixes it on the branch and pushes.",
    "template.threadsPr.label": "Address the threads of a pull request",
    "template.implement.label": "Implement from a description",
    "template.implement.description":
      "Implements what I describe in an isolated copy of the workspace, with tests.",
    "template.rebase.label": "Rebase a branch",
    "template.rebase.description":
      "Rebases the branch onto its target, resolves conflicts and pushes.",
    "template.rebasePr.label": "Rebase a pull request",
    "template.workOnIssue.label": "Work on an issue",
    "template.workOnIssue.description":
      "Implements the issue in an isolated copy of the workspace, with tests, and commits.",
    "template.refineIssue.label": "Refine an issue",
    "template.refineIssue.description":
      "Reads the issue and the code, and tells me what it needs to be ready: criteria, questions, a split.",
    "template.followChannel.label": "Follow a channel",
    "template.followChannel.description":
      "Reads what came in a channel, keeps a short summary up to date and proposes replies. It sends nothing.",
    "template.keepKnowledge.label": "Keep my knowledge",
    "template.keepKnowledge.description":
      "Reads what my sessions and my tools ended with, and writes in my knowledge base what is worth keeping.",
    "template.fillKnowledge.label": "Fill my knowledge",
    "template.fillKnowledge.description":
      "Reads a workspace and my tools, and writes the first things of my knowledge base. It changes no file.",
    "template.input.things": "Things at most",
    "template.input.things.help":
      "A first run of 40 is enough to judge what it writes. Another goes on from there.",
    "template.output.kept": "What it kept",
    "template.output.filled": "What it wrote, and what it left",
    "template.input.channel": "Channel",
    "template.input.brief": "Summary so far",
    "template.input.readTo": "Read up to",
    "template.output.summary": "Summary",
    "template.output.replies": "Proposed replies",
    "template.input.issue": "Issue",
    "template.input.copyName": "Name of the copy",
    "template.input.copyName.help":
      "The isolated copy takes the issue's key; its branch is the one the issue names.",
    "template.input.base": "Start from",
    "template.input.base.help":
      "The branch of the open issue that blocks it, else the default branch.",
    "template.input.mr": "Merge request",
    "template.input.pr": "Pull request",
    "template.input.description": "Description",
    "template.input.branch": "Branch",
    "template.input.failedJobs": "Failed jobs",
    "template.input.threads": "Threads",
    "template.input.name": "Branch name",
    "template.input.name.help": "The isolated copy and its branch take this name.",
    "template.input.what": "What to do",
    "template.input.onto": "Rebase onto",

    "author.title": "Create with Claude",
    "author.panel": "Author",
    "author.intro":
      "Describe the agent to create or change. Claude reads my agents and what Daive knows of the targets, then proposes the agent: nothing is saved until I click.",
    "author.suggestReview":
      "An agent that reviews a merge request and points out the risks, without publishing anything.",
    "author.suggestList": "Which agents do I have, and what does each do?",
    "author.failed": "Claude could not start.",
    "author.prefill": (p: { label: string }) => `Change the agent “${p.label}”: `,
    "author.subtitle": "It reads my agents and proposes; I save.",
    "author.placeholder": "Describe the agent to create or change",

    "proposal.newTitle": (p: { label: string }) => `Proposed agent: ${p.label}`,
    "proposal.editTitle": (p: { label: string }) => `Proposed changes to “${p.label}”`,
    "proposal.changes": (p: { fields: string }) => `Changes: ${p.fields}.`,
    "proposal.open": "Open in the editor",
    "proposal.save": "Save",
    "proposal.saved": "Saved.",
    "proposal.same": "Saved",
    "proposal.openSaved": "Open",
    "proposal.gone": "This agent no longer exists: I can open it in the editor as a new agent.",
    "proposal.unreadable": "This proposal does not read as an agent.",
    "proposal.savedToast": (p: { label: string }) => `Agent “${p.label}” saved`,

    "tool.checkAgent": "Checks the agent",
    "tool.listAgents": "Reads my agents",
    "tool.readAgent": "Reads an agent",
    "tool.proposeAgent": "Proposes an agent",

    "dock.title": "Claude",
    "dock.subtitleDraft": "It writes this draft, the editor follows",
    "dock.subtitleAgent": (p: { name: string }) => `It writes agents/${p.name}.json`,
    "dock.introDraft":
      "Tell me what the agent should do, what it starts on and what it gives back: I write its file, you watch the form fill in beside, and you save it when it suits you.",
    "dock.introAgent":
      "I can change this agent with you: I write its file, the form follows, and I check what Daive sees in it.",
    "dock.suggestReview": "An agent that reviews a merge request and leaves me its remarks",
    "dock.suggestFix": "An agent that fixes the CI when the pipeline fails",
    "dock.suggestTriage": "An agent that triages an issue and proposes a plan",
    "dock.suggestExplain": "Explain what this agent does",
    "dock.suggestImprove": "Make its instructions more precise",
    "dock.suggestCheck": "Check that it is ready to run",
    "dock.placeholder": "Describe what the agent should do, or what to change",

    "draft.createFailed": "The draft could not be created",
    "draft.retry": "Try again",
    "draft.brokenDescription":
      "Its file does not read as an agent: Claude may be writing it, or the JSON is broken.",
    "draft.discard": "Discard the draft",
    "draft.goneTitle": "This draft no longer exists",
    "draft.goneDescription": "It was discarded, or saved from another tab.",
    "draft.fromTemplate": (p: { id: string }) => `Template ${p.id}`,
    "draft.copyOf": (p: { name: string }) => `Copy of ${p.name}`,
    "draft.discarded": "Draft discarded",
    "draft.discardFailed": "The draft could not be discarded",
  },
})

export default [AgentMessages]
