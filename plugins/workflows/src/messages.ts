import { defineMessages, type Formatters } from "@daive/sdk/i18n"

/**
 * The sentences of the workflows plugin: its list, its bench, a run as it goes, `Then`, the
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
    "step.ask": "Ask me",
    "step.if": "If",
    "step.parallel": "In parallel",
    "step.each": "For each",
    "step.repeat": "Repeat",
    "step.wait": "Wait until",
    "step.otherwise": "Otherwise",
    "step.forEachOf": (p: { name: string }) => `For each ${p.name}`,
    "step.repeatUntil": (p: { what: string }) => `Repeat until ${p.what}`,

    // The list, and the keyboard
    "page.title": "Workflows",
    "page.new": "New",
    "page.newEmpty": "Empty",
    "page.newFromRun": "From a run",
    "page.templates": "Templates",
    "page.createWithClaude": "Create with Claude",
    "page.description":
      "Jobs done once, step by step, kept as recipes that wait, repeat and ask me.",
    "list.label": "Workflows",
    "list.empty": "No workflow yet. Do it once, keep it.",
    "list.emptyDescription":
      "A workflow is a file of the project, workflows/<name>.json: its steps, and what flows between them.",
    "list.lastCost": (p: { amount: number }, f: Formatters) => `Last run ${f.usd(p.amount)}`,
    "list.deleted": (p: { name: string }) => `The workflow ${p.name} left the project.`,
    "list.notFoundDescription": "It may have been deleted or renamed.",
    "list.back": "Back to the workflows",
    "workflow.problems": "Problems",
    "workflow.steps": "Steps",
    "list.pickRun": "Pick a run",
    "list.errorTitle": "Could not read the workflows.",
    "list.tryAgain": "Try again",
    "list.notFound": (p: { name: string }) => `No workflow is called ${p.name}.`,
    "list.noTarget": "no target",
    "list.steps": (p: { count: number }, f: Formatters) =>
      f.plural(p.count, { one: `${p.count} step`, other: `${p.count} steps` }),
    "list.draftsOpen": (p: { count: number }, f: Formatters) =>
      f.plural(p.count, { one: `${p.count} draft open`, other: `${p.count} drafts open` }),
    "list.problems": (p: { count: number }, f: Formatters) =>
      f.plural(p.count, { one: `${p.count} problem`, other: `${p.count} problems` }),
    "list.delete": "Delete",
    "list.deleteConfirm": (p: { name: string }) =>
      `Delete the workflow ${p.name}? Its file leaves the project.`,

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
    "then.adding": "Adding it to the bench",
    "then.failed": "It could not be added to the bench.",

    // The bench
    "bench.draft": "Draft",
    "bench.saved": "saved",
    "bench.on": (p: { target: string }) => `On ${p.target}`,
    "bench.runAll": "Run all",
    "bench.runToHere": "Run to here",
    "bench.dryRun": "Try it without writing",
    "bench.save": "Save",
    "bench.open": "Open",
    "bench.gets": "Gets",
    "bench.gave": "Gave",
    "bench.lastTry": (p: { at: string }) => `last try, ${p.at}`,
    "bench.ifFails": "If it fails",
    "bench.ifFailsStop": "Stop",
    "bench.ifFailsContinue": "Go on",
    "bench.empty": "Start from a run you did, or add a first step.",
    "bench.addStep": "Add a step",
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
    "bench.valueNow": (p: { condition: string; value: string }) =>
      `${p.condition} · now ${p.value}`,
    "bench.stopFirst": "A try of this draft is still running. Stop it and start this one?",
    "bench.moreItems": (p: { count: number }) => `${p.count} more`,

    "bench.canvas": "The steps of the workflow",
    "bench.loading": "Reading the draft",
    "bench.errorTitle": "Could not read this draft.",
    "bench.goneTitle": "This draft is not here any more.",
    "bench.goneDescription": "It was kept as a workflow, or thrown away.",
    "bench.brokenDescription": "Its workflow.json is not a workflow. Fix it, or throw it away.",
    "bench.discard": "Throw the draft away",
    "bench.label": "Label",
    "bench.description": "Description",
    "bench.startsFrom": "It starts from",
    "bench.budget": "Budget a run",
    "bench.shared": "Shared: several runs at once on the same target",
    "bench.step": "Step",
    "bench.id": "Id",
    "bench.stepLabel": "Label",
    "bench.action": "Action",
    "bench.function": "Function",
    "bench.pickAction": "Pick an action",
    "bench.pickFunction": "Pick a function",
    "bench.question": "Question",
    "bench.show": "What it shows",
    "bench.waitFor": "Wait for",
    "bench.waitUntil": "Until",
    "bench.upTo": "Up to",
    "bench.turnsUpTo": "Turns at most",
    "bench.of": "For each of",
    "bench.atOnce": "At once",
    "bench.when": "When",
    "bench.case": (p: { index: number }) => `Case ${p.index}`,
    "bench.addCase": "Add a case",
    "bench.otherwise": "Otherwise",
    "bench.addOtherwise": "Add Otherwise",
    "bench.branch": (p: { index: number }) => `Branch ${p.index}`,
    "bench.addBranch": "Add a branch",
    "bench.within": "In",
    "bench.addHere": "Add a step here",
    "bench.addAfter": "Add after",
    "bench.wrap": "Put it in",
    "bench.remove": "Remove",
    "bench.moveUp": "Move earlier",
    "bench.moveDown": "Move later",
    "bench.undo": "Undo",
    "bench.redo": "Redo",
    "bench.noCondition": "No condition yet.",
    "bench.selectStep": "Pick a step to see what it gets and what it gave.",
    "bench.retries": "Tries again",
    "bench.retriesNone": "Never",
    "bench.fieldCompared": "Compared on",
    "bench.trying": "A try is running.",
    "bench.stopTry": "Stop it and start this one",
    "bench.stopFailed": "The try could not be stopped.",
    "bench.keys": "Bench",
    "bench.keyLeft": "The card on the left",
    "bench.keyRight": "The card on the right",
    "bench.keyUp": "The card above",
    "bench.keyDown": "The card below",
    "bench.keyOpen": "Open the card's panel",
    "bench.keyClose": "Leave the panel",
    "bench.keyRemove": "Remove the step",
    "bench.keyAdd": "Add a step after it",
    "bench.writeFailed": "The draft could not be written.",
    "bench.keepFailed": "The workflow could not be kept.",
    "bench.savedAs": (p: { name: string }) => `Kept as workflows/${p.name}.json.`,
    "given.pick": "Use a value",
    "given.none": "Nothing is known here yet.",
    "given.clear": "Type a value instead",
    "given.wrongType": (p: { input: string }) => `Not of the type ${p.input} takes.`,
    "list.drafts": "Drafts",
    "bench.runsFailed": "Could not read the runs.",
    "bench.estimate": (p: { amount: number }, f: Formatters) => `≈ ${f.usd(p.amount)}`,
    "bench.noRuns": "No run has ended yet.",
    "bench.opening": "Opening the bench",
    "list.openFailed": "The bench could not be opened.",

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
    "keep.askEachTime": "Ask each time",
    "keep.otherwise": "otherwise it keeps the value",
    "keep.inputOf": (p: { input: string; step: string }) => `${p.input} of “${p.step}”`,
    "keep.cancel": "Cancel",
    "keep.confirm": "Keep the workflow",

    // A run, as it goes
    "run.working": (p: { duration: string; spent: number; budget: number }, f: Formatters) =>
      `Working · ${p.duration} · ${f.usd(p.spent)} of ${f.usd(p.budget)}`,
    "run.stop": "Stop",
    "run.edit": "Edit",
    "run.tryAgain": "Try again",
    "run.eachOf": (p: { count: number; name: string; atOnce: number }) =>
      `For each of ${p.count} ${p.name} · ${p.atOnce} at once`,
    "run.progress": (p: { done: number; working: number }) =>
      `${p.done} done · ${p.working} working`,
    "run.failed": (p: { count: number }) => `${p.count} failed`,
    "run.needsMe": (p: { count: number }) => `${p.count} needs me`,
    "run.pending": "pending",
    "run.items": (p: { count: number }, f: Formatters) =>
      f.plural(p.count, { one: "1 item", other: `${p.count} items` }),
    "run.turn": (p: { turn: number; upTo: number }) => `${p.turn} of ${p.upTo}`,
    "run.spent": (p: { spent: number; budget: number }, f: Formatters) =>
      `${f.usd(p.spent)} of ${f.usd(p.budget)}`,
    "run.canvas": "The steps of the run",
    "run.noCopyTitle": "Could not read the workflow of this run.",
    "run.stopFailed": "The run could not be stopped.",
    "run.start": "Start",
    "run.empty": "Nothing yet",
    "run.select": "Pick a step to see what it was given and what it gave.",
    "mark.needsMe": "needs me",
    "mark.skipped": "skipped",
    "panel.run": "Its run",
    "panel.cost": "Cost",
    "panel.kept": "Kept from",
    "panel.gets": "Gets",
    "panel.gave": "Gave",
    "panel.nothing": "Nothing yet.",
    "panel.error": "Could not read this step.",
    "panel.close": "Close",
    "panel.notStarted": "Not started yet.",
    "items.label": (p: { name: string }) => `The items of ${p.name}`,
    "items.pending": "Not started",
    "items.item": (p: { index: number }) => `Item ${p.index}`,
    "items.needsMe": "Needs me",
    "items.failed": "Failed",
    "items.working": "Working",
    "items.showDone": (p: { count: number }) => `Show the ${p.count} done`,
    "items.showAll": "Show all",
    "items.paused": "Its run was paused",
    "items.none": "0 of 0",

    // What a run asks me
    "ask.budget": (p: { spent: number; budget: number }, f: Formatters) =>
      `Spent ${f.usd(p.spent)} of ${f.usd(p.budget)}. Go on with ${f.usd(p.budget)} more?`,
    "ask.budgetDetail": (p: { count: number }, f: Formatters) =>
      f.plural(p.count, {
        zero: "An estimate by Claude Code.",
        one: "An estimate by Claude Code. 1 item is left.",
        other: `An estimate by Claude Code. ${p.count} items are left.`,
      }),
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
    "ask.namedByOthers": (p: { target: string }) =>
      `Act on ${p.target}? It was named by text written by others.`,
    "ask.actOnIt": "Act on it",
    "ask.skipIt": "Skip it",

    // Why a step waits, ends or fails as it runs
    "wait.until": (p: { what: string; now: string; read: string; upTo: string }) =>
      `Waits until ${p.what} · now ${p.now}, read ${p.read} ago · gives up at ${p.upTo}`,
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
    "step.childLost": "Its run cannot be followed any more.",
    "step.childEnded": (p: { status: string }) => `Its run ended ${p.status}.`,
    "step.treatedAsFailed": "Treated as failed.",
    "step.sentKept": "It was sent: nothing left again.",
    "step.budget": "Budget",
    "wait.step": (p: { step: string }) => `Waits for “${p.step}”`,
    "end.budget": "Stopped at its budget.",
    "end.outputWrong": (p: { name: string }) =>
      `The output ${p.name} is not of the type the workflow gives.`,
    "run.missing": (p: { name: string }) => `The workflow ${p.name} is not in this project.`,
    "run.invalid": (p: { name: string }) =>
      `The workflow ${p.name} has problems: fix its file first.`,
    "run.noCopy": "This run kept no copy of its workflow.",
    "refused.authorNothing": "Claude writes in a draft: open the bench first.",
    "refused.unknown": (p: { name: string }) => `No workflow is called ${p.name}.`,
    "refused.remove": (p: { reason: string }) => `The workflow could not be removed: ${p.reason}`,
    "refused.save": (p: { reason: string }) => `The workflow could not be kept: ${p.reason}`,
    "refused.name": (p: { name: string }) =>
      `${p.name} cannot name a workflow: lower case, digits and dashes only, not starting with draft-.`,
    "refused.taken": (p: { name: string }) =>
      `A workflow is called ${p.name} already. Pick another name.`,
    "refused.notWorkflow": "The draft is not a workflow yet: fix its file first.",
    "refused.runNotEnded": "This run has not ended yet: a bench starts from a run that is over.",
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
    "issue.functionGone": (p: { function: string }) =>
      `The function ${p.function} is not in this project.`,
    "issue.refUnknown": (p: { ref: string }) => `Nothing is called ${p.ref} here.`,
    "issue.refLater": (p: { ref: string }) =>
      `${p.ref} comes later: a step reads only what is done before it.`,
    "issue.refType": (p: { ref: string; input: string }) =>
      `${p.ref} is not of the type ${p.input} takes.`,
    "issue.refMaybe": (p: { ref: string; input: string }) =>
      `${p.ref} may be empty, and ${p.input} needs a value.`,
    "issue.inputMissing": (p: { input: string }) => `${p.input} needs a value.`,
    "issue.targetKind": (p: { action: string; kind: string }) =>
      `${p.action} does not take a target of the kind ${p.kind}.`,
    "issue.whenWrong": (p: { reason: string }) => `This condition cannot be read: ${p.reason}`,
    "issue.notAList": (p: { ref: string }) => `${p.ref} is not a list.`,
    "issue.waitNoTarget": "The workflow starts from no target: there is nothing to wait on.",
    "issue.waitNoLimit": "A wait says how long: a time, or a condition with Up to.",
    "issue.freshSince": (p: { since: string }) =>
      `${p.since} is not a step before this wait, in the same block.`,
    "issue.retryWrite": "A write is never tried again.",
    "issue.tooMany": (p: { max: number }) => `More than ${p.max} steps.`,
    "issue.tooDeep": (p: { max: number }) => `More than ${p.max} blocks inside each other.`,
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
    "dock.failed": "Claude could not be opened beside the bench.",
    "dock.key": "Claude beside the bench",

    // Worth a word, blocks nothing
    "advice.sameFolder": "Several steps write in the same folder at once. Give each its own copy.",
    "advice.writeInEach":
      "A write inside For each asks once per item. Draft inside, write once after.",
    "advice.askedTwice": "The write after this question asks too: you would be asked twice.",
    "advice.exclusive":
      "This workflow is exclusive: inside For each on the same target, its runs go one at a time. Mark it shared.",
  },
})

export default [WorkflowsMessages]
