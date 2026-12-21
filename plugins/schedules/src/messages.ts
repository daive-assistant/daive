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
    "issue.action": (p: { action: string }) => `“${p.action}” does not name an action.`,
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
    "page.description": "Runs only while Daive is running.",
    "page.new": "New schedule",
    "list.errorTitle": "Could not read the schedules.",
    "list.empty": "Nothing scheduled yet.",
    "list.emptyHelp": "A schedule runs an agent, a script or a new session at a time I choose.",
    "list.nothingHere": "Nothing runs on this machine.",
    "list.all": "All schedules",
    "list.notHere": "Not on here",
    "list.turnOn": "Turn on here",
    "list.unknown": (p: { name: string }) => `No schedule is called ${p.name} here.`,
    "list.back": "All schedules",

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
    "state.asksFirst": "Asks first",
    "state.alone": "Alone",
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
    "say.asksFirst": "Each time waits for my go-ahead.",

    // The pane of one schedule
    "pane.inGit": "in git",
    "pane.edit": "Edit",
    "pane.runNow": "Run now",
    "pane.more": "More",
    "pane.next": (p: { times: string }) => `Next: ${p.times}`,
    "pane.noNext": "No time to come.",
    "pane.ifMissed": (p: { words: string }) => `If missed: ${p.words}`,
    "pane.runs": "Runs",
    "pane.in": "In",
    "pane.volume": "Volume",
    "pane.openAction": "Open it",
    "pane.noWorkspace": "No workspace here",
    "pane.howItStarts": "How it starts",
    "pane.noRule": "It has no rule on this machine yet.",
    "pane.lastRuns": "Last runs",
    "pane.noRuns": "No run yet.",
    "pane.runsError": "Could not read its runs.",
    "pane.openRun": "Open the run",
    "pane.dryRun": "Dry run",
    "pane.reviewApprove": "Review and approve",
    "pane.pickAnother": "Pick another",
    "pane.pickWorkspace": "Pick a workspace",
    "pane.resume": "Resume now",
    "pane.forget": "Forget it",
    "pane.issues": "What is wrong with its file",
    "volume.perDay": (p: { n: number }, f: Formatters) =>
      f.plural(p.n, { one: "1 run a day", other: `${f.number(p.n)} runs a day` }),
    "volume.perWeek": (p: { n: number }, f: Formatters) =>
      f.plural(p.n, { one: "1 run a week", other: `${f.number(p.n)} runs a week` }),
    "volume.perMonth": "1 run a month",
    "volume.usually": (p: { duration: string }) => `usually ${p.duration}`,
    "volume.unknown": "Duration known after 3 runs",

    // The menu of a schedule
    "menu.pause": "Pause until",
    "menu.tomorrow": "Tomorrow",
    "menu.monday": "Monday",
    "menu.pickDate": "Pick a date",
    "menu.untilResume": "Until I resume",
    "menu.turnOff": "Turn off here",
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
    "delete.plain": (p: { name: string }) =>
      `This deletes schedules/${p.name}.json. Its runs stay.`,
    "delete.turnOff": "Turn off here",
    "delete.file": "Delete the file",
    "delete.cancel": "Cancel",
    "forget.title": (p: { name: string }) => `Forget “${p.name}”?`,
    "forget.body": "Its rule and what this machine knows of it go. Its runs stay.",
    "forget.confirm": "Forget it",
    "change.failed": "Could not change the schedule.",

    // Its form
    "form.newTitle": "New schedule",
    "form.label": "Label",
    "form.when": "When",
    "form.late": "If missed",
    "form.workspace": "Workspace",
    "form.workspaceNone": "None",
    "form.workspaceHelp": "Another machine finds it by its repository, else by its name.",
    "form.save": "Save",
    "form.create": "Create",
    "form.discard": "Discard",
    "form.noSecret": "This file goes in git with the project: no secret here.",
    "form.changed": "The file changed since I opened it.",
    "form.loadTheirs": "Load theirs",
    "form.keepMine": "Keep mine",
    "form.offline": "Not created: Daive did not answer.",
    "form.notSaved": "Not saved: Daive did not answer.",
    "form.gone": "This file is gone: there is nothing to edit.",

    // Turning a schedule on here
    "turnOn.title": (p: { label: string }) => `Turn on “${p.label}” on this machine?`,
    "turnOn.runs": (p: { when: string; action: string; workspace: string }) =>
      `${p.when}, it runs “${p.action}” in ${p.workspace}.`,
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
  },
})

export default [ScheduleMessages]
