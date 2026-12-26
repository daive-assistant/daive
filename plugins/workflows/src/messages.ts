import { defineMessages, type Formatters } from "@daive/sdk/i18n"

/**
 * The sentences of the workflows plugin: its list, its editor, a run as it goes, `Then`, the
 * questions a run asks me, and what is wrong with a workflow's file (`workflows.issue.*`) or worth
 * a word (`advice.*`). What a model reads (a tool's description) is English in the code, never here.
 */
export const WorkflowsMessages = defineMessages("workflows", {
  en: {
    nav: "Workflows",
    kind: "Workflow",
    kindPlural: "Workflows",

    // The kinds of step, as the editor offers them
    "step.action": "Action",
    "step.function": "Function",
    "step.code": "Code",
    "step.event": "Record an event",
    "step.ask": "Ask me",
    "step.if": "If",
    "step.parallel": "In parallel",
    "step.each": "For each",
    "step.repeat": "Repeat",
    "step.wait": "Wait until",
    "step.otherwise": "Otherwise",
    "step.forEachOf": (p: { name: string }) => `For each ${p.name}`,

    // The list, and the keyboard
    "page.title": "Workflows",
    "page.new": "New workflow",
    "page.more": "More ways to start",
    "page.newFromRun": "Start from a run",
    "page.createWithClaude": "Write with Claude",
    "page.description":
      "Jobs done once, step by step, kept as recipes that wait, repeat and ask me.",
    "list.mine": "My workflows",
    "list.search": "Search a workflow",
    "list.all": "All",
    "list.shown": (p: { shown: number; count: number }, f: Formatters) =>
      f.plural(p.count, {
        one: `${p.shown} workflow of ${p.count}`,
        other: `${p.shown} workflows of ${p.count}`,
      }),
    "list.ready": "Ready",
    "list.unreadable": "Unreadable file",
    "list.noDescription": "No description.",
    "list.nothing": "No workflow matches this search.",
    "list.clear": "Clear the search",
    "list.edit": "Edit",
    "list.fix": "Open",
    "list.launch": "Launch",
    "list.more": (p: { name: string }) => `More about ${p.name}`,
    "list.editWithClaude": "Edit with Claude",
    "list.duplicate": "Duplicate",
    "list.download": "Download its file",
    "list.runs": "See its runs",
    "list.confirmDelete": "Delete it?",
    "list.deleteFailed": "The workflow could not be deleted.",
    "list.cannotLaunch": "Fix its problems first.",
    "list.templates": "Start from a template",
    "list.templatesHelp": "A workflow made from a template is mine: I change it as I like.",
    "list.useTemplate": "Use this template",
    "list.needs": (p: { what: string }) => `Needs ${p.what}`,
    "list.empty": "No workflow yet. Do it once, keep it.",
    "list.emptyDescription":
      "A workflow is a file of the project, workflows/<name>.json: its steps, and what flows between them.",
    "list.lastCost": (p: { amount: number }, f: Formatters) => `Last run ${f.usd(p.amount)}`,
    "list.deleted": (p: { name: string }) => `The workflow ${p.name} left the project.`,
    "list.notFoundDescription": "It may have been deleted or renamed.",
    "list.back": "Back to the workflows",
    "launchOn.title": "On what",
    "launchOn.description": (p: { kinds: string }) => `It starts from a target: ${p.kinds}.`,
    "launchOn.placeholder": "Its reference or its address",
    "launchOn.recent": "From my last runs",
    "launchOn.hint": "I type its reference, or paste its address.",
    "launchOn.nothing": "No target of that kind has this reference.",
    "list.pickRun": "Pick a run",
    "list.errorTitle": "Could not read the workflows.",
    "list.tryAgain": "Try again",
    "list.notFound": (p: { name: string }) => `No workflow is called ${p.name}.`,
    "list.steps": (p: { count: number }, f: Formatters) =>
      f.plural(p.count, { one: `${p.count} step`, other: `${p.count} steps` }),
    "list.draftsOpen": (p: { count: number }, f: Formatters) =>
      f.plural(p.count, { one: `${p.count} draft open`, other: `${p.count} drafts open` }),
    "list.problems": (p: { count: number }, f: Formatters) =>
      f.plural(p.count, { one: `${p.count} problem`, other: `${p.count} problems` }),
    "list.delete": "Delete",

    // Then
    "then.button": "Then",
    "then.tooltip": "Add a next step",
    "then.title": "Then, with what it gave",
    "then.after": "After",
    "then.search": "Search the actions",
    "then.ready": "Ready with what it gave",
    "then.oneMore": "Needs one more thing",
    "then.or": "Or",
    "then.youGive": (p: { name: string }) => `you give ${p.name}`,
    "then.asksFirst": "asks first",
    "then.takes": (p: { input: string; output: string }) => `${p.input} ← its ${p.output}`,
    "then.keys": "↑↓ choose · ↵ add it · esc close",
    "then.nothing": "Nothing takes what it gave. Pick any action, and fill it by hand.",
    "then.error": "Could not read what comes next.",
    "then.estimate": (p: { amount: number }, f: Formatters) => `≈ ${f.usd(p.amount)}`,
    "then.gave": (p: { what: string }) => `gave ${p.what}`,
    "then.gaveNothing": "gave nothing",
    "then.count": (p: { count: number; name: string }) => `${p.count} ${p.name}`,
    "then.anyAction": "Any action",
    "then.choices": "What comes next",
    "then.adding": "Adding it to the workflow",
    "then.failed": "It could not be added to the workflow.",

    // The canvas: the exits of a block, and the frame around what it holds
    "exit.after": "After",
    "exit.item": "Each item",
    "exit.turn": "Each turn",
    "frame.each": (p: { atOnce: number }) => `For each item, ${p.atOnce} at once`,
    "frame.repeat": (p: { upTo: number }, f: Formatters) =>
      f.plural(p.upTo, { one: "Once at most", other: `Again, up to ${p.upTo} times` }),
    "frame.turn": (p: { turn: number; upTo: number }) => `Turn ${p.turn} of ${p.upTo}`,
    "frame.if": "The first that is true",
    "frame.parallel": "At the same time",
    "block.cases": (p: { count: number }, f: Formatters) =>
      f.plural(p.count, { one: "1 case", other: `${p.count} cases` }),
    "block.branches": (p: { count: number }, f: Formatters) =>
      f.plural(p.count, { one: "1 branch", other: `${p.count} branches` }),

    // What the editor adds
    "add.code": "Runs a few lines I write here, for this step alone",
    "add.ask": "Asks me a question, and waits for my answer",
    "add.wait": "Waits a time, or until something holds",
    "add.if": "Runs the first case that is true",
    "add.parallel": "Runs its branches at the same time",
    "add.each": "Runs its steps for each item of a list",
    "add.repeat": "Runs its steps again until something holds",
    "add.actions": "My actions",
    "add.logic": "Logic",
    "add.me": "Me and time",
    "add.functions": "Functions",
    "add.event": "Records one of my events, which my automations may start on",
    "add.events": "My events to record",

    // The editor
    "editor.untitled": "Untitled workflow",
    "editor.name": "The workflow's label",
    "editor.new": "not kept yet",
    "editor.ready": "Ready to launch",
    "editor.problems": "Problems to fix",
    "editor.draftProblems": "The workflow",
    "editor.launch": "Launch",
    "editor.launchDraft": "Save it first: Launch runs the workflow I kept.",
    "editor.launchProblems": "Fix its problems first.",
    "editor.claude": "Claude beside it",
    "editor.more": "More",
    "editor.launchCard": "Launch",
    "editor.byItself": "By itself",
    "editor.inspector": "Settings of the card",
    "editor.close": "Close the panel",
    "editor.duplicate": "Duplicate the step",
    "editor.remove": "Remove the step",
    "editor.settings": "Settings",
    "editor.try": "Try",
    "editor.what": "What it is",
    "editor.startsFrom": "It starts from",
    "editor.startsFromOne": (p: { kind: string }) => `Each run works on one ${p.kind}.`,
    "editor.startsFromHelp": "What I launch it on. Nothing: it is launched by itself.",
    "editor.budget": "Its budget",
    "editor.budgetHelp": "Once a run has spent it, the run asks me before it goes on.",
    "permissions.label": "Workflows",
    "permissions.help":
      "Each write the steps of a workflow make through a plugin: it asks me every time, or leaves by itself.",
    "permissions.review": "Not as I approved it on this machine: each of its writes asks me.",
    "permissions.variables": "It uses variables I have not approved: each of its writes asks me.",
    "editor.writes": "What it writes",
    "editor.writesHelp":
      "Each write its steps make through a plugin: whether it asks me before it leaves. My save approves what I allow, on this machine; a try always asks.",
    "editor.writesNone": "Its Function steps write nothing.",
    "editor.writesCode": "The code of a step always asks. An action follows its own settings.",
    "editor.writeAsks": "Ask me",
    "editor.writeAllowed": "Allow",
    "editor.writeOf": (p: { write: string }) => `${p.write}: ask me or allow`,
    "editor.writesUnapproved":
      "This workflow is not as I last approved it here: these writes ask me until I approve them.",
    "editor.writesVariables": (p: { names: string }) =>
      `It uses variables that are not as I approved them (${p.names}): these writes ask me until I approve them in Tooling › Variables.`,
    "editor.writesApprove": "Approve",
    "editor.keptAllowing": (p: { writes: string }) =>
      `Workflow kept. It writes without asking me: ${p.writes}.`,
    "editor.gets": "What it gets",
    "editor.getsNothing": "It takes nothing.",
    "editor.failsHelp": "What the workflow does when this step fails.",
    "editor.removeCase": "Remove this case",
    "editor.inputs": "What I give it",
    "editor.inputsHelp": "Asked at each launch. Any step may read them.",
    "editor.outputs": "What it gives",
    "editor.outputsHelp": "Once it is over. A workflow that calls this one reads them by name.",
    "editor.form": "What I fill in",
    "editor.formHelp": "Asked with the question. The steps after it may read them.",
    "editor.answers": "My answers",
    "editor.answersHelp": "The buttons of the question. An If may read the one I press.",
    "editor.noAnswers": "None: I read it and press Go on.",
    "editor.answer": (p: { index: number }) => `Answer ${p.index}`,
    "editor.answerYes": "Yes",
    "editor.answerNo": "No",
    "editor.addAnswer": "Add an answer",
    "editor.removeAnswer": "Remove this answer",
    "editor.removeBranch": "Remove this branch",
    "editor.trySteps": "The last try",
    "editor.tryIt": "Try it",
    "editor.tryItHelp":
      "A try runs the steps for real, on a draft of this workflow: what I kept does not change.",
    "editor.empty": "Add a first step",
    "editor.emptyHelp":
      "Pick one on the left, press the + of the Launch card, or start from a run I did.",
    "editor.json": "Its JSON",
    "editor.jsonHelp":
      "The whole workflow, as its file holds it. What I apply is one change: I can undo it.",
    "editor.jsonWrong": "This is not a workflow. Fix it before applying it.",
    "editor.jsonNotJson": "This is not JSON.",
    "editor.jsonReset": "Back to the draft",
    "editor.jsonApply": "Apply",
    "editor.kept": "The workflow is saved.",
    "editor.brokenTitle": "This file is not a workflow.",

    "editor.tryBar": "Each step runs for real.",

    // The fields I am asked, and what the workflow gives
    "fields.reads": "What it reads",
    "fields.output": (p: { name: string }) => `the output ${p.name}`,
    "fields.addOutput": "Add an output",
    "fields.stillRead": (p: { count: number; what: string }, f: Formatters) =>
      f.plural(p.count, {
        one: `${p.what} reads it. Without it, that is a problem to fix.`,
        other: `${p.what} read it. Without it, each is a problem to fix.`,
      }),

    // Trying a draft
    "bench.fateKept": "The next try keeps it: it did not change.",
    "bench.why.same": "The next try runs it.",
    "bench.why.changed": "The next try runs it: I changed it.",
    "bench.why.actionChanged": "The next try runs it: its action changed.",
    "bench.why.after": "The next try runs it: a step before it runs.",
    "bench.why.failed": "The next try runs it: it failed.",
    "bench.why.never": "The next try runs it.",
    "bench.on": (p: { target: string }) => `On ${p.target}`,
    "bench.runAll": "Run all",
    "bench.runToHere": "Run to here",
    "bench.dryRun": "Try it without writing",
    "bench.save": "Save",
    "bench.open": "Open",
    "bench.ifFails": "If it fails",
    "bench.ifFailsStop": "Stop",
    "bench.ifFailsContinue": "Go on",
    "bench.neverRun": "No data yet. Run to here to see it.",
    "bench.unknownAction": (p: { action: string }) => `${p.action} is not in this project.`,
    "bench.pickAnother": "Pick another",
    "bench.forgotten": "The last try is gone: every step will run.",
    "bench.notFollowed": (p: { target: string }) =>
      `${p.target} is not followed: its pipeline cannot be watched. Open it in GitLab's page, or wait a time instead.`,
    "bench.changing": (p: { step: string; count: number }, f: Formatters) =>
      f.plural(p.count, {
        zero: `Changing “${p.step}” runs it.`,
        one: `Changing “${p.step}” runs it and 1 step after it.`,
        other: `Changing “${p.step}” runs it and ${p.count} steps after it.`,
      }),
    "bench.kept": (p: { step: string }) => `“${p.step}” is kept.`,
    "bench.filesStay": "Files stay as the last try left them.",
    "bench.ignoreOld": (p: { step: string }) =>
      `Ignore what was already there when “${p.step}” began`,
    "bench.triesOne": (p: { count: number }) => `Tries 1 of ${p.count} items`,
    "bench.runOthers": (p: { count: number }) => `Run the other ${p.count}`,
    "bench.trueNow": (p: { condition: string }) => `${p.condition} · true now`,
    "bench.falseNow": (p: { condition: string }) => `${p.condition} · false now`,
    "bench.stopFirst": "A try of this draft is still running. Stop it and start this one?",

    "bench.canvas": "The steps of the workflow",
    "bench.loading": "Reading the draft",
    "bench.errorTitle": "Could not read this draft.",
    "bench.goneTitle": "This draft is not here any more.",
    "bench.goneDescription": "It was kept as a workflow, or thrown away.",
    "bench.brokenDescription": "Its workflow.json is not a workflow. Fix it, or throw it away.",
    "bench.discard": "Throw the draft away",
    "bench.label": "Label",
    "bench.description": "Description",
    "bench.budget": "Budget a run",
    "bench.stepLabel": "Label",
    "bench.action": "Action",
    "bench.function": "Function",
    "bench.pickAction": "Pick an action",
    "bench.session": "Session",
    "bench.sessionNew": "A new one",
    "bench.sessionOf": (p: { step: string }) => `The one of “${p.step}”`,
    "bench.sessionHelp": (p: { step: string }) =>
      `Claude goes on with all it knows from “${p.step}”, on the same target and inputs, and gives its outputs again: what reads “${p.step}” after this step reads the new ones.`,
    "bench.message": "Message",
    "bench.messageLast": (p: { message: string }) => `Last sent: ${p.message}`,
    "step.goesOnIn": (p: { step: string }) => `Goes on in ${p.step}`,
    "bench.pickFunction": "Pick a function",
    "bench.event": "Event",
    "bench.eventForReal":
      "A try records it for real, and my automations may start on it. “Try it without writing” starts none.",
    "bench.pickEvent": "Pick an event",
    "bench.noEvents": "I have no event yet.",
    "bench.openEvents": "Create one in Events",
    "bench.code": "Its code",
    "bench.codeHelp":
      "A TypeScript module, run as a script is: its default export takes what the step gets, and returns what it gives. Each write it makes through Daive asks me.",
    "bench.codeGets": "Its code reads each one by its name, input.<name>.",
    "bench.codeGives": "What it gives",
    "bench.codeGivesHelp": "What its code returns, by name. The steps after it may read them.",
    "bench.codeName": "Name",
    "bench.codeValue": (p: { name: string }) => `The value of ${p.name}`,
    "bench.codeAdd": "Add a value",
    "bench.codeRemove": (p: { name: string }) => `Remove ${p.name}`,
    "bench.codeNameWrong": "Lower case, digits and _, and not one that is there already.",
    "bench.codeTimeout": "Stopped after, in seconds",
    "bench.codeTimeoutHelp": "120 without one, 3600 at most.",
    "bench.question": "Question",
    "bench.show": "What it shows",
    "bench.waitFor": "Wait for",
    "bench.waitUntil": "Until",
    "bench.upTo": "Up to",
    "bench.turnsUpTo": "Turns at most",
    "bench.of": "For each of",
    "bench.atOnce": "At once",
    "bench.case": (p: { index: number }) => `Case ${p.index}`,
    "bench.addCase": "Add a case",
    "bench.branch": (p: { index: number }) => `Branch ${p.index}`,
    "bench.addBranch": "Add a branch",
    "bench.within": "In",
    "bench.wrap": "Put it in a block",
    "bench.moveUp": "Move earlier",
    "bench.moveDown": "Move later",
    "bench.undo": "Undo",
    "bench.redo": "Redo",
    "bench.noCondition": "No condition yet.",
    "bench.retries": "Tries again",
    "bench.retriesNone": "Never",
    "bench.fieldCompared": "Compared on",
    "bench.trying": "A try is running.",
    "bench.stopTry": "Stop it and start this one",
    "bench.stopFailed": "The try could not be stopped.",
    "bench.keys": "Workflow editor",
    "bench.keyLeft": "The card on the left",
    "bench.keyRight": "The card on the right",
    "bench.keyUp": "The card above",
    "bench.keyDown": "The card below",
    "bench.keyRemove": "Remove the step",
    "bench.keyAdd": "Add a step after it",
    "bench.keyDuplicate": "Duplicate the step",
    "bench.writeFailed": "The draft could not be written.",
    "given.pick": "Use a value",
    "given.target": "Works on",
    "given.workflowTarget": "The workflow's target",
    "given.fromTarget": "Read from its target",
    "given.none": "Nothing is known here yet.",
    "given.clear": "Type a value instead",
    "given.wrongType": (p: { input: string }) => `Not of the type ${p.input} takes.`,
    "bench.runsFailed": "Could not read the runs.",
    "bench.estimate": (p: { amount: number }, f: Formatters) => `≈ ${f.usd(p.amount)}`,
    "bench.noRuns": "No run has ended yet.",
    "bench.opening": "Opening the workflow",
    "list.openFailed": "The workflow could not be opened.",

    // What will happen to a step on the next try
    "fate.kept": "kept",
    "fate.runs": "will run",
    "fate.actionChanged": "will run · the agent changed",
    "fate.changed": "will run · after a change",

    // Keep it
    "keep.title": "Keep it as a workflow",
    "keep.name": "Name",
    "keep.file": "File",
    "keep.startsFrom": "It starts from",
    "keep.triedOn": (p: { target: string }) => `(you tried it on ${p.target})`,
    "keep.noTarget": "nothing: it is launched by itself",
    "keep.budget": "Budget",
    "keep.perRun": (p: { amount: number }, f: Formatters) => `${f.usd(p.amount)} a run`,
    "keep.lastCost": (p: { amount: number }, f: Formatters) =>
      `(a whole run cost ${f.usd(p.amount)} on the last try)`,
    "keep.allows": "Writes without asking me:",
    "keep.askEachTime": "Ask each time",
    "keep.otherwise": "otherwise it keeps the value",
    "keep.inputOf": (p: { input: string; step: string }) => `${p.input} of “${p.step}”`,
    "keep.cancel": "Cancel",
    "keep.confirm": "Keep the workflow",

    // A run, as it goes
    "run.stop": "Stop",
    "run.edit": "Edit",
    "run.tryAgain": "Try again",
    "run.eachOf": (p: { count: number; name: string; atOnce: number }) =>
      `For each of ${p.count} ${p.name} · ${p.atOnce} at once`,
    "run.progress": (p: { done: number; working: number }) =>
      `${p.done} done · ${p.working} working`,
    "run.failed": (p: { count: number }) => `${p.count} failed`,
    "run.needsMe": (p: { count: number }, f: Formatters) =>
      f.plural(p.count, { one: "1 needs me", other: `${p.count} need me` }),
    "run.items": (p: { count: number }, f: Formatters) =>
      f.plural(p.count, { one: "1 item", other: `${p.count} items` }),
    "run.spent": (p: { spent: number; budget: number }, f: Formatters) =>
      `${f.usd(p.spent)} of ${f.usd(p.budget)}`,
    "run.canvas": "The steps of the run",
    "run.noCopyTitle": "Could not read the workflow of this run.",
    "run.start": "Start",
    "run.select": "Pick a step to see what it was given and what it gave.",
    "mark.needsMe": "needs me",
    "mark.skipped": "skipped",
    "panel.run": "Its run",
    "panel.cost": "Cost",
    "panel.kept": "Kept from",
    "panel.gets": "Gets",
    "panel.gave": "Gave",
    "panel.nothing": "Nothing.",
    "panel.error": "Could not read this step.",
    "panel.notStarted": "Not started yet.",
    "items.label": (p: { name: string }) => `The items of ${p.name}`,
    "items.pending": "Not started",
    "items.item": (p: { index: number }) => `Item ${p.index}`,
    "items.needsMe": "Needs me",
    "items.failed": "Failed",
    "items.working": "Working",
    "items.showDone": (p: { count: number }) => `Show the ${p.count} done`,
    "items.showAll": "Show all",
    "items.none": "0 of 0",

    // What a run asks me
    "ask.budget": (p: { spent: number; budget: number }, f: Formatters) =>
      `Spent ${f.usd(p.spent)} of ${f.usd(p.budget)}. Go on with ${f.usd(p.budget)} more?`,
    "ask.stopHere": "Stop here",
    "ask.goOn": "Go on",
    "ask.cut": (p: { count: number }, f: Formatters) =>
      f.plural(p.count, {
        one: "Daive stopped while 1 step was working.",
        other: `Daive stopped while ${p.count} steps were working.`,
      }),
    "ask.resumeThem": "Resume them",
    "ask.leaveThem": "Leave them stopped",
    "ask.paused": (p: { step: string }) => `The run of “${p.step}” was paused.`,
    "ask.resumeIt": "Resume it",
    "ask.treatAsFailed": "Treat as failed",
    "ask.maySent": (p: { step: string }) => `“${p.step}” may have been sent before Daive stopped.`,
    "ask.wasSent": "It was sent, go on",
    "ask.sendAgain": "Send it again",
    "ask.codeCut": (p: { step: string }) =>
      `Daive stopped while the code of “${p.step}” was running. Run it again?`,
    "ask.runAgain": "Run it again",
    "ask.namedByOthers": (p: { target: string }) =>
      `Act on ${p.target}? It was named by text written by others.`,
    "ask.actOnIt": "Act on it",
    "ask.skipIt": "Skip it",

    // Why a step waits, ends or fails as it runs
    "wait.steps": (p: { count: number }) => `Waits for ${p.count} steps`,
    "wait.time": (p: { at: number }, f: Formatters) => `Waits until ${f.dateTime(p.at)}`,
    "step.notGreen": (p: { turns: number }) => `Not green after ${p.turns} turns.`,
    "step.tooManyItems": (p: { max: number; count: number }) =>
      `${p.max} at most, it got ${p.count}. Filter the list before.`,
    "step.alreadySent": "already sent, kept",
    "step.notFollowed": (p: { target: string }) => `${p.target} is not followed.`,
    "step.actionGone": (p: { action: string }) => `The action ${p.action} is not here any more.`,
    "step.conditionWrong": (p: { reason: string }) => `The condition cannot be read: ${p.reason}`,
    "step.heldBack": (p: { step: string }) =>
      `The try stops here: “${p.step}” needs what a write held back would give.`,
    "step.skipped": "Skipped",
    "step.failed": "The step failed.",
    "step.noTarget": (p: { ref: string }) => `${p.ref} is not a target.`,
    "step.functionGone": (p: { function: string }) =>
      `The function ${p.function} is not here any more.`,
    "step.sessionNotOpen": (p: { step: string }) =>
      `${p.step} did not end well in this run: there is no session to go on in.`,
    "step.messageEmpty": "Its message is empty: nothing was sent.",
    "step.childLost": "Its run cannot be followed any more.",
    "step.childEnded": (p: { status: string }) => `Its run ended ${p.status}.`,
    "step.treatedAsFailed": "Treated as failed.",
    "step.sentKept": "It was sent: nothing left again.",
    "step.budget": "Budget",
    "wait.step": (p: { step: string }) => `Waits for “${p.step}”`,
    "end.budget": "Stopped at its budget.",
    "end.outputWrong": (p: { name: string; reason: string }) =>
      `The output ${p.name} is not of the type the workflow gives. ${p.reason}`,
    "dryRun.before": "Only writes through Daive are held. The code of a step runs for real.",
    "dryRun.after": "What the code of a step did by itself was not held.",
    "run.missing": (p: { name: string }) => `The workflow ${p.name} is not in this project.`,
    "run.invalid": (p: { name: string }) =>
      `The workflow ${p.name} has problems: fix its file first.`,
    "run.noCopy": "This run kept no copy of its workflow.",
    "refused.changed": "The workflow changed since: read it again before you approve it.",
    "refused.authorWriting":
      "Claude is still changing this workflow, and saving would approve its writes: wait for its answer.",
    "refused.authorNothing": "Claude writes in a draft: open the workflow first.",
    "refused.unknown": (p: { name: string }) => `No workflow is called ${p.name}.`,
    "refused.remove": (p: { reason: string }) => `The workflow could not be removed: ${p.reason}`,
    "refused.save": (p: { reason: string }) => `The workflow could not be kept: ${p.reason}`,
    "refused.name": (p: { name: string }) =>
      `${p.name} cannot name a workflow: lower case, digits and dashes only, not starting with draft-.`,
    "refused.taken": (p: { name: string }) =>
      `A workflow is called ${p.name} already. Pick another name.`,
    "refused.notWorkflow": "The draft is not a workflow yet: fix its file first.",
    "refused.runNotEnded": "This run has not ended yet: a workflow starts from a run that is over.",
    "refused.noRun": (p: { run: string }) => `No run is called ${p.run}.`,
    "refused.template": (p: { id: string }) => `No template is called ${p.id}.`,
    "refused.unreadable": (p: { name: string }) =>
      `The workflow ${p.name} cannot be read: fix its file first.`,
    "refused.askUnknown": (p: { step: string; input: string }) =>
      `${p.input} of ${p.step} is not an input of a step that can be asked.`,

    // The templates of New
    "template.threeReviewers.label": "Three reviewers",
    "template.threeReviewers.description":
      "Three reviews of a merge request side by side: security, tests and clarity.",
    "template.fixUntilGreen.label": "Review, then fix until green",
    "template.fixUntilGreen.description":
      "A review, fixes until the pipeline passes, then the comments after my yes.",

    // What is wrong with a workflow's file
    "issue.empty": "No step yet.",
    "issue.fileName": (p: { name: string }) =>
      `${p.name} cannot name a workflow: lower case, digits and dashes only.`,
    "issue.unreadable": (p: { reason: string }) => `This file is not a workflow: ${p.reason}`,
    "issue.idTaken": (p: { id: string }) => `Two steps are called ${p.id}.`,
    "issue.idReserved": (p: { id: string }) =>
      `${p.id} names what a reference reads: call the step something else.`,
    "issue.actionGone": (p: { action: string; draft: number }) =>
      p.draft === 1
        ? `${p.action} is a draft: a step calls only what is kept. Save it first.`
        : `${p.action} is not in this project.`,
    "issue.eventEmpty": "Pick the event it records",
    "issue.eventGone": (p: { event: string }) => `No event of mine is called ${p.event}`,
    "issue.eventField": (p: { event: string; field: string }) =>
      `${p.event} has no field ${p.field}`,
    "issue.functionGone": (p: { function: string }) =>
      `The function ${p.function} is not in this project.`,
    "issue.refUnknown": (p: { ref: string }) => `Nothing is called ${p.ref} here.`,
    "issue.refLater": (p: { ref: string }) =>
      `${p.ref} comes later: a step reads only what is done before it.`,
    "issue.refType": (p: { ref: string; input: string }) =>
      `${p.ref} is not of the type ${p.input} takes.`,
    "issue.refMaybe": (p: { ref: string; input: string }) =>
      `${p.ref} may be empty, and ${p.input} needs a value.`,
    "issue.givenWrong": (p: { input: string; reason: string }) => `${p.input}: ${p.reason}`,
    "issue.inputMissing": (p: { input: string }) => `${p.input} needs a value.`,
    "issue.targetKind": (p: { action: string; kind: string }) =>
      `${p.action} does not take a target of the kind ${p.kind}.`,
    "issue.conditionEmpty": "It needs a condition.",
    "issue.questionEmpty": "It needs a question to ask me.",
    "issue.codeEmpty": "It needs its code.",
    "issue.codeNoScripts":
      "A step runs code with the plugin Scripts, which this project does not list.",
    "issue.fieldTaken": (p: { name: string }) => `Two fields are called ${p.name}.`,
    "issue.fieldReserved": (p: { name: string }) =>
      `The step gives ${p.name} already: call the field something else.`,
    "issue.outputEmpty": (p: { name: string }) => `${p.name} reads nothing yet.`,
    "issue.defaultWrong": (p: { name: string }) =>
      `The default of ${p.name} is not a value of its type.`,
    "issue.whenWrong": (p: { reason: string }) => `This condition cannot be read: ${p.reason}`,
    "issue.notAList": (p: { ref: string }) =>
      p.ref.trim() === "" ? "It needs a list to go over." : `${p.ref} is not a list.`,
    "issue.waitNoTarget": "The workflow starts from no target: there is nothing to wait on.",
    "issue.waitNoLimit": "A wait says how long: a time, or a condition with Up to.",
    "issue.freshSince": (p: { since: string }) =>
      `${p.since} is not a step before this wait, in the same block.`,
    "issue.notAWrite": (p: { function: string }) =>
      `${p.function} is allowed without asking, and is not a write of this project.`,
    "issue.retryWrite": "A write is never tried again.",
    "issue.tooMany": (p: { max: number }) => `More than ${p.max} steps.`,
    "issue.tooDeep": (p: { max: number }) => `More than ${p.max} blocks inside each other.`,
    "issue.unknownKey": (p: { key: string; kind: string }) =>
      `“${p.key}” is not a key of a step of kind ${p.kind}: remove it, or fix its name.`,
    "issue.sessionGone": (p: { step: string }) =>
      `No step is called ${p.step}: name the step whose session goes on.`,
    "issue.sessionNotAgent": (p: { step: string }) =>
      `${p.step} is not an agent: it opens no session a message can go to.`,
    "issue.sessionLater": (p: { step: string }) =>
      `${p.step} does not come before this step: its session is not open yet.`,
    "issue.sessionInEach": (p: { step: string }) =>
      `${p.step} is inside For each: it opens one session for each item, and only a step beside it can take one up.`,
    "issue.sessionOfAnother": (p: { step: string; first: string }) =>
      `${p.step} goes on in the session of ${p.first}: name ${p.first}, which opened it.`,
    "issue.sessionAction": (p: { step: string; action: string }) =>
      `The session of ${p.step} is one of ${p.action}: this step calls the same agent.`,
    "issue.sessionGiven": (p: { key: string; step: string }) =>
      `A step that goes on in a session keeps the target and the inputs of ${p.step}: remove ${p.key}.`,
    "issue.messageMissing": "This step goes on in a session: write the message it sends.",
    "issue.messageAlone": "A message goes to a session: name the step that opened it.",
    "issue.cycle": (p: { action: string }) =>
      `${p.action} comes back to this workflow: a workflow never calls itself.`,

    // Claude, beside the bench
    "tool.findActions": "Find actions",
    "tool.findReferences": "Find references",
    "tool.checkWorkflow": "Check the workflow",
    "tool.readLastTry": "Read the last try",
    "dock.title": "Claude",
    "dock.subtitle": "Writes this workflow with you",
    "dock.intro":
      "Tell me what the workflow does. I write its steps in this draft, and you try each one here.",
    "dock.suggestReview": "Review the merge request, then fix what it finds",
    "dock.suggestGreen": "Fix the pipeline until it is green",
    "dock.suggestNext": "Add a step after the last one, with what it gave",
    "dock.placeholder": "Describe a step, or ask for a change",
    "dock.failed": "Claude could not be opened beside the workflow.",
    "dock.key": "Claude beside the workflow",

    // Worth a word, blocks nothing
    "advice.sameFolder": "Several steps write in the same folder at once. Give each its own copy.",
    "advice.writeInEach":
      "A write inside For each asks once per item. Draft inside, write once after.",
    "advice.refOptional": (p: { ref: string; input: string }) =>
      `${p.ref} may be left out, and ${p.input} needs a value.`,
    "advice.askedTwice": "The write after this question asks too: you would be asked twice.",
    "advice.sessionAtOnce": (p: { step: string }) =>
      `Several steps may write to the session of ${p.step} at once: it takes one message at a time, the others fail.`,
    "advice.exclusive":
      "This workflow is exclusive: inside For each on the same target, its runs go one at a time. Mark it shared.",
  },
})

export default [WorkflowsMessages]
