import { defineMessages, type Formatters } from "@daive/sdk/i18n"

/**
 * The sentences of the schedules plugin: why a schedule is refused, and what is wrong with a
 * schedule's file, by field.
 */
export const ScheduleMessages = defineMessages("schedules", {
  en: {
    nav: "Schedules",

    "refused.changed": "The file changed since I opened it.",
    "refused.unknown": (p: { name: string }) => `No schedule is called ${p.name}.`,
    "refused.invalid": "This schedule has problems: fix them first.",
    "refused.write": (p: { reason: string }) => `Could not write the file: ${p.reason}`,
    "refused.once": "A one-time run is a launch: use Launch at instead.",
    "refused.tooOften": (p: { what: string }) =>
      p.what === "newSession"
        ? "A new session more than 4 times a day fills my sessions. Make it an agent."
        : "At most every 15 minutes for an action that opens Claude.",
    "refused.newer": "Written by a newer Daive: it is not rewritten.",

    "issue.label": "Give it a name.",
    "issue.noAction": "Pick what it runs.",
    "issue.noWorkspace": "Pick the workspace it runs in.",
    "issue.elsewhere": (p: { workspaces: string }) => `What it runs only works in ${p.workspaces}.`,
    "issue.action": (p: { action: string }) => `“${p.action}” does not name an action.`,
    "issue.inputWrong": (p: { input: string }) =>
      `“${p.input}” has a value to fix: a field in it is missing or wrong.`,
    "issue.once": "A one-time run is a launch: use Launch at instead.",
    "issue.tooOftenSession":
      "A new session more than 4 times a day fills my sessions. Make it an agent.",
    "issue.tooOftenClaude": "At most every 15 minutes for an action that opens Claude.",
    "issue.unreadable": (p: { reason: string }) => `This file is not a schedule: ${p.reason}`,
    "issue.newer": "Written by a newer Daive.",
    "issue.fileName": (p: { name: string }) =>
      `“${p.name}” cannot name a schedule: lower case, digits and dashes only.`,
    "cue.teammatePushes": "A teammate's schedule « Release notes » is pulled from git",
    "cue.teammateEdits": "A teammate moves « Merged yesterday » from 08:00 to 09:00",
    "cue.branchWithout":
      "A branch without the folder schedules/ is checked out; with back, the first one again",

    // The page and its list
    "page.title": "Schedules",
    "page.description":
      "What runs by itself at a time I choose: an agent, a script, a new session. Only while Daive is running.",
    "page.new": "New schedule",
    "page.newWithClaude": "Create with Claude",
    "view.label": "Show the schedules as",
    "view.list": "List",
    "view.week": "Next 7 days",
    "list.errorTitle": "Could not read the schedules.",
    "list.empty": "Nothing scheduled yet.",
    "list.emptyHelp": "A schedule runs an agent, a script or a new session at a time I choose.",
    "list.nothingHere": "Nothing runs on this machine.",
    "list.all": "My schedules",
    "list.notHere": "Not on here",
    "list.turnOn": "Turn on here",
    "list.unknown": "No such schedule",
    "list.unknownHelp": (p: { name: string }) =>
      `No schedule is called ${p.name} here. Its file may be on another branch.`,
    "list.notHereHelp":
      "Their files came with the project. Each runs on this machine once I turn it on here.",
    "list.back": "Schedules",
    "row.onHere": (p: { label: string }) => `${p.label}, on here`,
    "row.runNow": (p: { label: string }) => `Run ${p.label} now`,
    "row.edit": (p: { label: string }) => `Edit ${p.label}`,
    "row.more": (p: { label: string }) => `More about ${p.label}`,
    "row.next": (p: { distance: string }) => `Next ${p.distance}`,
    "row.lastRun": "Last run",
    "row.never": "No run yet",
    "row.dryRun": "dry run",
    // Where a schedule stands
    "state.unreadable": "Unreadable",
    "state.gone": "File gone",
    "state.actionGone": "Action gone",
    "state.needsFolder": "Needs a folder",
    "state.offHere": "Off here",
    "state.paused": "Paused",
    "state.needsApproval": "Needs my approval",
    "state.fellBack": "Asks first again",
    "state.changed": "Asks me again",
    "state.dryRun": "Dry run",
    "state.asksFirst": "Asks me",
    "state.alone": "Starts alone",
    "say.unreadable": "It does not run until the file is fixed.",
    "say.gone": "Its file is gone, maybe on another branch. It does not run.",
    "say.actionGone": (p: { action: string }) =>
      `“${p.action}” is not in this project now. It does not run.`,
    "say.needsFolder": (p: { repo: string }) =>
      `No workspace here is ${p.repo}. Pick one for this machine.`,
    "say.offHere": "It does not run on this machine.",
    "say.pausedUntil": (p: { until: string }) =>
      `Until ${p.until}. What it skips meanwhile is not caught up.`,
    "say.pausedForever": "Until I resume. What it skips meanwhile is not caught up.",
    "say.fellBack": (p: { n: number }) => `${p.n} failures in a row while alone.`,
    "say.fellBackLast": (p: { n: number; reason: string }) =>
      `${p.n} failures in a row while alone. Last: ${p.reason}`,
    // The page of one schedule
    "pane.inGit": "in git",
    "pane.edit": "Edit",
    "pane.onHere": "On here",
    "pane.delete": "Delete",
    "pane.when": "When",
    "pane.whenHelp": "Its moment, in this machine's time.",
    "pane.settings": "Settings",
    "pane.settingsHelp": "What it runs, and what happens around it.",
    "pane.action": "Runs",
    "pane.ifMissed": "If missed",
    "pane.meanwhile": "Still running",
    "pane.meanwhileValue": "A time that comes while it still runs is skipped.",
    "pane.file": "File",
    "pane.howItStartsHelp": "Whether it waits for me before each run.",
    "pane.lastWeekHelp": "This moment, replayed on when Daive really ran.",
    "pane.lastRunsHelp": "Those it started. A run I launch myself is not among them.",
    "pane.runNow": "Run now",
    "pane.in": "In",
    "pane.volume": "Volume",
    "pane.openAction": "Open it",
    "pane.noWorkspace": "No workspace here",
    "pane.anywhere": "No workspace: it needs none",
    "pane.howItStarts": "My go-ahead",
    "pane.noRule": "It has no rule on this machine yet.",
    "pane.lastRuns": "History",
    "pane.noRuns": "No run yet.",
    "pane.runsError": "Could not read its runs.",
    "pane.openRun": "Open the run",
    "pane.dryRun": "Dry run",
    "pane.reviewApprove": "Review and approve",
    "pane.pickAnother": "Pick another",
    "pane.pickWorkspace": "Pick a workspace",
    "pane.resume": "Resume now",
    "pane.forget": "Forget it",
    "volume.perDay": (p: { n: number }, f: Formatters) =>
      f.plural(p.n, { one: "1 run a day", other: `${f.number(p.n)} runs a day` }),
    "volume.perWeek": (p: { n: number }, f: Formatters) =>
      f.plural(p.n, { one: "1 run a week", other: `${f.number(p.n)} runs a week` }),
    "volume.perMonth": "1 run a month",
    "volume.usually": (p: { duration: string }) => `usually ${p.duration}`,
    "volume.unknown": "Duration known after 3 runs",

    // The menu of a schedule
    "menu.pause": "Pause until",
    "menu.duplicate": "Duplicate",
    "menu.tomorrow": "Tomorrow",
    "menu.monday": "Monday",
    "menu.pickDate": "Pick a date",
    "menu.untilResume": "Until I resume",
    "menu.dryRunAgain": "Dry run again",
    "menu.delete": "Delete",
    "menu.forget": "Forget it",
    "pause.title": (p: { label: string }) => `Pause “${p.label}” until`,
    "pause.date": "Until",
    "pause.confirm": "Pause",
    "pause.cancel": "Cancel",
    "delete.title": (p: { label: string }) => `Delete “${p.label}”?`,
    "delete.inGit": (p: { name: string }) =>
      `This deletes schedules/${p.name}.json from the project: it goes for everyone at their next pull. Turn it off here instead?`,
    "delete.inGitOff": (p: { name: string }) =>
      `This deletes schedules/${p.name}.json from the project: it goes for everyone at their next pull. Its runs stay.`,
    "delete.plain": (p: { name: string }) =>
      `This deletes schedules/${p.name}.json. Its runs stay.`,
    "delete.turnOff": "Turn off here",
    "delete.file": "Delete the file",
    "forget.title": (p: { name: string }) => `Forget “${p.name}”?`,
    "forget.body": "Its rule and what this machine knows of it go. Its runs stay.",
    "forget.confirm": "Forget it",
    "change.failed": "Could not change the schedule.",

    // Its editor
    "editor.newTitle": "New schedule",
    "editor.loading": "Loading the schedule",
    "editor.fileIs": "Its file:",
    "editor.create": "Create the schedule",
    "editor.save": "Save the schedule",
    "editor.missing": (p: { readonly sections: string }) => `Still to fill in: ${p.sections}`,
    "editor.onceHint": "One time is a launch: I confirm it, no schedule is made.",
    "editor.stale": "The file changed since I opened it.",
    "editor.notFound": "Nothing to start from",
    "editor.notFoundHelp": "The schedule to copy is not here. Its file may be on another branch.",
    "editor.step.when": "Name and time",
    "editor.step.whenHelp": "What I call it, and when it rings.",
    "editor.step.what": "What it runs",
    "editor.step.whatHelp": "The action, and the workspace it works in.",
    "editor.step.starts": "How it runs",
    "editor.step.startsHelp": "How it starts, and what happens to a time that is missed.",
    "editor.step.review": "Review",
    "editor.step.reviewHelp": "The schedule as it stands.",
    "editor.section.identity": "Identity",
    "editor.section.when": "When",
    "editor.section.what": "What it runs",
    "editor.section.where": "Where",
    "editor.section.starts": "How it runs",
    "editor.help.identity": "How I find it among my schedules.",
    "editor.help.when": "In this machine's time, while Daive is running.",
    "editor.help.what": "One action of this project, with the values it starts with.",
    "editor.help.where": "The workspace the run works in.",
    "editor.help.starts": "How it starts, and what happens to a time that is missed.",
    "editor.labelPlaceholder": "Weekly digest",
    "editor.summary": "In short",
    "editor.summary.when": "Rings",
    "editor.summary.runs": "Runs",
    "editor.summary.where": "In",
    "editor.summary.starts": "Starts",
    "editor.summary.nothing": "Nothing picked yet",
    "editor.machine": "This machine",
    "editor.machineNew": "On here from its creation. Elsewhere, off until someone turns it on.",
    "editor.machineEdit": "Saving changes the file, not whether it is on here.",
    "editor.launchOnce":
      "Once is a launch, not a schedule: the launch opens for me to confirm, and no file is kept.",

    // When, as cards
    "when.once": "Once",
    "when.onceHelp": "A date and a time",
    "when.every": "At intervals",
    "when.everyHelp": "Every few minutes or hours",
    "when.daily": "Every day",
    "when.dailyHelp": "At one or more times",
    "when.some": "Some days",
    "when.someHelp": "The days of the week I pick",
    "when.monthly": "Every month",
    "when.monthlyHelp": "On a day of the month",
    "when.cron": "Cron",
    "when.cronHelp": "A five field expression",
    "when.kind": "The kind of moment",
    "when.date": "Date",
    "when.time": "Time",
    "when.times": "Times",
    "when.timeAt": (p: { n: number }) => `Time ${p.n}`,
    "when.addTime": "Add a time",
    "when.removeTime": (p: { time: string }) => `Remove ${p.time}`,
    "when.interval": "Every",
    "when.amount": "How many",
    "when.unit": "Unit",
    "when.minutes": "Minutes",
    "when.hours": "Hours",
    "when.days": "Days",
    "when.between": "Only between two times",
    "when.from": "From",
    "when.to": "To",
    "when.day": "Day of the month",
    "when.dayNumber": (p: { n: number }) => `Day ${p.n}`,
    "when.lastDay": "Last day",
    "when.dayHelp": "A month without that day is left out. Last day always exists.",
    "when.expression": "Expression",
    "when.expressionHelp": "Minute, hour, day of the month, month, day of the week.",
    "when.day.mon": "Mon",
    "when.day.tue": "Tue",
    "when.day.wed": "Wed",
    "when.day.thu": "Thu",
    "when.day.fri": "Fri",
    "when.day.sat": "Sat",
    "when.day.sun": "Sun",
    "when.nextTimes": "Next times",
    "when.noNext": "No time to come.",
    "when.silent": "It rings nothing here as it stands.",

    // What it runs
    "what.kind": "The kind of action",
    "what.action": "Action",
    "what.pick": "Pick one",
    "what.loading": "Reading the actions",
    "what.none": "Nothing in this project can run in a workspace yet.",
    "what.gone": (p: { action: string }) =>
      `“${p.action}” is not in this project now. Pick another.`,
    "what.issues": "This action has problems: fix them first.",
    "what.open": "Open it",
    "what.byDefault": (p: { value: string }) => `By default: ${p.value}`,
    "what.default": "Its default",
    "what.fromWorkspace": "From the workspace",
    "what.asks": "Left empty, each time waits for me to fill it.",
    "what.leaveOut": "Leave it out",
    "what.notHere": "A target or a file is not fixed here: a launch gives it.",
    "what.noMessage": "Without a message, the session opens and waits for me.",
    "what.yes": "Yes",
    "what.no": "No",

    // Its drafts and the author
    "draft.brokenDescription": "This draft does not read as a schedule yet.",
    "draft.createFailed": "Could not keep the draft.",
    "draft.discardFailed": "Could not throw the draft away.",
    "draft.retry": "Try again",
    "draft.discard": "Throw away",
    "draft.goneTitle": "This draft is gone",
    "draft.goneHelp": "It was thrown away, or became a schedule.",
    "draft.copyOf": (p: { name: string }) => `Copy of ${p.name}`,
    "draft.copyLabel": (p: { label: string }) => `Copy of ${p.label}`,
    "dock.title": "Schedule author",
    "dock.subtitle": "Fills this draft with me",
    "dock.intro":
      "Tell me what should happen, and when. I fill the form as we talk; you read it and create it.",
    "dock.placeholder": "What should happen, and when?",
    "dock.suggestDigest": "Every Monday morning, a digest of what merged last week",
    "dock.suggestTidy": "Every evening, list what I left unfinished",
    "dock.suggestPick": "What in this project is worth scheduling?",
    "author.failed": "Could not open the author.",

    // Its form
    "form.label": "Name",
    "form.late": "If missed",
    "form.workspace": "Workspace",
    "form.workspaceHelp": "Another machine finds it by its repository, else by its name.",
    "form.workspaceNone": "Pick a workspace",
    "form.anywhere": "What it runs works in no workspace: there is none to pick.",
    "form.noSecret": "This file goes in git with the project: no secret here.",
    "form.loadTheirs": "Load theirs",
    "form.keepMine": "Keep mine",
    "form.notCreated": "Not created: Daive did not answer.",
    "form.notSaved": "Not saved: Daive did not answer.",

    // Turning a schedule on here
    "turnOn.title": (p: { label: string }) => `Turn on “${p.label}” on this machine?`,
    "turnOn.runs": (p: { when: string; action: string; workspace: string }) =>
      `${p.when}, it runs “${p.action}” in ${p.workspace}.`,
    "turnOn.runsAnywhere": (p: { when: string; action: string }) =>
      `${p.when}, it runs “${p.action}”, in no workspace.`,
    "turnOn.session": (p: { when: string; workspace: string }) =>
      `${p.when}, it opens a new session in ${p.workspace} with this message:`,
    "turnOn.everyMachine":
      "It runs on every machine where someone turned it on: Daive does not know who else did.",
    "turnOn.noWorkspace": "no workspace yet",
    "turnOn.cancel": "Cancel",
    "turnOn.confirm": "Turn on here",

    // How it starts, said before it is turned on or created
    "start.dryRun": "Starts as a dry run: what it would send through Daive is kept, not sent.",
    "start.dryRunScript":
      "Starts as a dry run: Daive holds what it sends through Daive. Its own code runs for real.",
    "start.ask": "Asks me first each time: this kind of action cannot run as a dry run.",
    "start.once": "Runs once.",
    "start.noWhen": "When? Try “every weekday at 9”, “every 15 minutes” or “tomorrow at 14:00”.",

    // Its shortcuts
    "shortcut.group": "Schedules",
    "shortcut.save": "Save the schedule",
    "shortcut.edit": "Edit the schedule",
    "shortcut.runNow": "Run the schedule now",
    "shortcut.new": "Write a new schedule",
    "shortcut.pause": "Pause the schedule",

    // The sentence: write it, see what is understood
    "sentence.label": "Say it in a sentence",
    "sentence.fill": "Fill in the form",
    "sentence.start": "Start from it",
    "sentence.help":
      "Every weekday at 9, every 15 minutes, on the 1st at 8. It fills the form; nothing is created.",
    "sentence.placeholder": "What should happen, and when?",
    "sentence.assumed": (p: { time: string }) => `${p.time}, not said`,
    "sentence.noWhen": "No time yet",
    "sentence.newSession": (p: { message: string }) => `New session: “${p.message}”`,
    "sentence.nothingToDo": "Nothing to do yet",
    "sentence.noWorkspace": "Pick a workspace",
    "sentence.lateSkip": "At its time only: a time missed is skipped.",
    "sentence.lateAny": "At its time, or as soon as Daive runs after that.",
    "sentence.late": (p: { minutes: number }, f: Formatters) => {
      const late =
        p.minutes % 60 === 0
          ? f.plural(p.minutes / 60, { one: "1 hour", other: `${f.number(p.minutes / 60)} hours` })
          : f.plural(p.minutes, { one: "1 minute", other: `${f.number(p.minutes)} minutes` })
      return `At its time, or as soon as Daive runs after that, up to ${late} late.`
    },
    "sentence.near": "Did I mean",
    "sentence.create": "Create",
    "sentence.launchAt": (p: { time: string }) => `Launch at ${p.time}`,
    "sentence.makeAgent": "Make it an agent",
    "sentence.notHeld": "What is not held?",

    // Claude's proposal, as a card in the conversation
    "tool.proposeSchedule": "Proposes a schedule",
    "tool.findActions": "Looks for what a schedule can run",
    "tool.findWorkspaces": "Reads my workspaces",
    "tool.checkSchedule": "Checks the draft",
    "proposal.title": (p: { label: string }) => `Schedule: ${p.label}`,
    "proposal.unreadable": "This proposal could not be read.",
    "proposal.when": "When",
    "proposal.runs": "Runs",
    "proposal.in": "In",
    "proposal.next": "Next",
    "proposal.nothingYet": "Nothing to do yet",
    "proposal.unknownAction": (p: { action: string }) =>
      `No action here is called “${p.action}”. Open it to pick one.`,
    "proposal.unknownWorkspace": (p: { workspace: string }) =>
      `No workspace here is called “${p.workspace}”.`,
    "proposal.open": "Open",
    "proposal.openSaved": "Open the schedule",
    "proposal.created": "Created",
    "proposal.createdToast": (p: { label: string }) => `Created the schedule ${p.label}.`,

    // The page when nothing is scheduled: sentences to click
    "example.weekday": (p: { action: string; workspace: string }) =>
      `Every weekday at 9, ${p.action} in ${p.workspace}`,
    "example.friday": (p: { workspace: string }) =>
      `Every friday at 17:00, list what I left unfinished in ${p.workspace}`,
    "example.monday": (p: { workspace: string }) =>
      `Every monday at 9, review the merge requests waiting for me in ${p.workspace}`,

    // The agenda
    "agenda.nowLabel": (p: { time: string }) => `Now, ${p.time}`,
    "agenda.empty": "Nothing to come in these days.",
    "agenda.today": "Today",
    "agenda.tomorrow": "Tomorrow",
    "agenda.more": (p: { n: number }, f: Formatters) => `and ${f.number(p.n)} more`,
    "agenda.nextWeek": "Show the next week",
    "agenda.often": "Often, on one line",
    "agenda.late": (p: { minutes: number }, f: Formatters) =>
      `Ran ${f.duration(p.minutes * 60_000)} late`,
    "agenda.ranMany": (p: { n: number; failed: number }, f: Formatters) => {
      const times = f.plural(p.n, { one: "once", other: `${f.number(p.n)} times` })
      return p.failed === 0 ? times : `${times}, ${f.number(p.failed)} failed`
    },
    "agenda.skipped": (p: { n: number; why: string }, f: Formatters) => {
      const times = f.plural(p.n, { one: "Skipped once", other: `Skipped ${f.number(p.n)} times` })
      return p.why === "" ? times : `${times}: ${p.why}`
    },
    "agenda.missed": (p: { n: number; until: string }, f: Formatters) =>
      `${f.plural(p.n, { one: "Missed once", other: `Missed ${f.number(p.n)} times` })}: Daive was not running until ${p.until}`,
    "agenda.nextMany": (p: { distance: string; n: number }, f: Formatters) =>
      p.n <= 1 ? p.distance : `${p.distance}, then ${f.number(p.n - 1)} more times`,
    "agenda.error": "Could not read what ran today.",

    "agenda.notRunning": (p: { until: string }) => `Daive was not running until ${p.until}`,
    "agenda.usuallyOff": "Daive usually off",
    "agenda.usuallyOffWeekdays": (p: { time: string; off: number; of: number }, f: Formatters) =>
      `Daive was not running at ${p.time} on ${f.number(p.off)} of the last ${f.number(p.of)} weekdays`,
    "agenda.usuallyOffWeekend": (p: { time: string; off: number; of: number }, f: Formatters) =>
      `Daive was not running at ${p.time} on ${f.number(p.off)} of the last ${f.number(p.of)} weekend days`,
    // Last week in Daive: the schedule replayed on when Daive really ran
    "lastWeek.title": "Last week in Daive",
    "lastWeek.summary": (
      p: { ran: number; of: number; onTime: number; at: string; late: number; missed: number },
      f: Formatters,
    ) => {
      const parts: Array<string> = []
      if (p.onTime > 0) {
        parts.push(
          p.at === "" ? `${f.number(p.onTime)} on time` : `${f.number(p.onTime)} at ${p.at}`,
        )
      }
      if (p.late > 0) parts.push(`${f.number(p.late)} when Daive opened`)
      if (p.missed > 0) parts.push(`${f.number(p.missed)} missed`)
      const head = `Ran ${f.number(p.ran)} of ${f.number(p.of)}`
      return parts.length === 0 ? head : `${head}: ${parts.join(", ")}`
    },
    "lastWeek.dense": (p: { ran: number; of: number }, f: Formatters) =>
      `Ran ${f.number(p.ran)} of ${f.number(p.of)} last week`,
    "lastWeek.nothingDue": "Nothing would have been due last week.",
    "lastWeek.measured":
      "What it would have done on my last week, measured while Daive ran for this project.",
    "lastWeek.none": "Last week in Daive appears once Daive has run for a day.",
    "lastWeek.short": (p: { n: number }, f: Formatters) =>
      f.plural(p.n, { one: "Only 1 day known.", other: `Only ${f.number(p.n)} days known.` }),
    "lastWeek.error": "Could not read when Daive ran.",
    "lastWeek.onTime": (p: { time: string }) => p.time,
    "lastWeek.late": (p: { time: string }) => `${p.time}, when Daive opened`,
    "lastWeek.missedOff": (p: { time: string }) => `Missed ${p.time}: Daive was not running`,
    "lastWeek.missedAsleep": (p: { time: string }) => `Missed ${p.time}: this Mac was asleep`,
    "lastWeek.dayDense": (p: { ran: number; of: number }, f: Formatters) =>
      `Ran ${f.number(p.ran)} of ${f.number(p.of)}`,
    "lastWeek.dayNone": "Nothing due",
    "sentence.missedOff": (p: { day: string; until: string }) =>
      `Missed on ${p.day}: Daive was not running until ${p.until}.`,
    "sentence.missedAsleep": (p: { day: string; until: string }) =>
      `Missed on ${p.day}: this Mac was asleep until ${p.until}.`,
    "pane.lastWeek": "Last week",

    // The page's states
    "page.automationsPaused": "Automations are paused: nothing starts.",
    "page.automationsSettings": "Settings",
    "list.filter": "Name, action, folder",
    "list.filterLabel": "Filter the schedules by label, action or folder",
    "list.noMatch": (p: { query: string }) => `No schedule matches “${p.query}”.`,

    // The palette
    "palette.group": "Schedules",
    "palette.new": "New schedule",
    "palette.open": (p: { label: string }) => `Open ${p.label}`,
    "palette.pause": (p: { label: string }) => `Pause ${p.label}`,
  },
})

export default [ScheduleMessages]
