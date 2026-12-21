import { defineMessages, type Formatters } from "@daive/sdk/i18n"

/**
 * The sentences of the Linear plugin. An issue is named by its key (`ENG-7`), passed as a
 * parameter: never by its title in a notice or a sentence that leaves the page.
 */
export const LinearMessages = defineMessages("linear", {
  en: {
    "nav.issues": "Issues",
    "list.title": "Issues",
    "list.empty": "No issue matches this view.",
    "list.unreadable": "The issues cannot be read.",
    "list.more": (p: { shown: number; total: number }, f: Formatters) =>
      `Showing ${f.number(p.shown)} of ${f.number(p.total)}. Narrow the filter to see the rest.`,
    "row.blockedBy": (p: { keys: string }) => `by ${p.keys}`,
    "row.noDescription": "No description",

    "connect.title": "Connect Linear",
    "connect.description": "Daive reads your issues with a personal API key, kept in your vault.",
    "action.openSettings": "Open settings",
    "state.reading": (p: { teams: string; count: number }, f: Formatters) =>
      p.teams === ""
        ? `Reading your issues: ${f.number(p.count)} so far`
        : `Reading ${p.teams}: ${f.plural(p.count, { one: "1 issue", other: `${f.number(p.count)} issues` })} so far`,
    "state.offline": (p: { at: number }, f: Formatters) =>
      `Linear cannot be reached. Showing issues as of ${f.time(p.at)}.`,
    "state.offlineNever": "Linear cannot be reached.",
    "state.refused": "Linear refused the key.",
    "state.limited": (p: { at: number }, f: Formatters) =>
      `Linear asks to slow down. Reading again at ${f.time(p.at)}.`,
    "stateType.triage": "Triage",
    "stateType.backlog": "Backlog",
    "stateType.unstarted": "Todo",
    "stateType.started": "Started",
    "stateType.completed": "Done",
    "stateType.canceled": "Canceled",
    "state.cut":
      "The copy stopped at 5,000 issues. Name fewer teams in the settings to copy them all.",

    "sync.at": (p: { when: string }) => `Synced ${p.when}`,
    "sync.reading": "Reading Linear",
    "sync.never": "Not read yet",
    "sync.failing": "Not read",
    "sync.limited": (p: { at: number }, f: Formatters) =>
      `Linear asks to slow down. Reading again at ${f.time(p.at)}.`,
    "source.synced": "My teams' issues",
    "source.view": "A view of Linear",

    "view.mine": "Mine",
    "view.all": "All issues",
    "views.heading": "Views",
    "views.new": "New view",
    "views.edit": "Edit the view",
    "views.follow": "Or follow a view from Linear",
    "views.followNone": "Linear has no view this key can see.",
    "views.unreadable": (p: { file: string }) =>
      `${p.file} cannot be read. Fix it in the repository.`,
    "views.linearGone": "This view no longer exists in Linear.",
    "views.remove": "Remove it",
    "views.missing": "This view no longer exists.",
    "views.refused.name": "Give the view a name.",
    "views.refused.missing": "This view no longer exists.",
    "views.refused.tooMany": (p: { max: number }, f: Formatters) =>
      `You have ${f.number(p.max)} views already. Remove one first.`,
    "views.editor.description":
      "A view lists the issues that pass its filter. It is a file of the project: your team gets it with git.",
    "views.editor.namePlaceholder": "This cycle",
    "views.editor.textHelp": "For example: team:ENG AND cycle:current AND NOT blocked",
    "views.editor.empty": "No condition yet: the view lists every issue.",
    "views.editor.preview": (p: { count: number }, f: Formatters) =>
      f.plural(p.count, { one: "1 issue", other: `${f.number(p.count)} issues` }),
    "views.editor.previewLoading": "Counting the issues",

    "filter.label": "Filter",
    "filter.placeholder": "Filter: team:ENG AND NOT blocked, or words of a title",
    "filter.clear": "Clear the filter",
    "filter.field.team": "Team",
    "filter.field.state": "State",
    "filter.field.label": "Label",
    "filter.field.project": "Project",
    "filter.field.linear_view": "View in Linear",
    "filter.field.parent": "Parent",
    "filter.field.state_type": "State type",
    "filter.field.priority": "Priority",
    "filter.field.cycle": "Cycle",
    "filter.field.assignee": "Assignee",
    "filter.field.estimate": "Estimate",
    "filter.field.blocked": "Blocked",
    "filter.field.overdue": "Overdue",
    "filter.field.title": "Title",
    "filter.field.key": "Key",
    "filter.placeholder.label": "ENG",
    "filter.placeholder.person": "me",
    "filter.placeholder.number": "3",
    "filter.placeholder.contains": "export",
    "filter.choice.current": "Current",
    "filter.choice.none": "None",

    "group.label": "Group",
    "group.state": "State",
    "group.cycle": "Cycle",
    "group.project": "Project",
    "group.priority": "Priority",
    "group.assignee": "Assignee",
    "group.noCycle": "No cycle",
    "group.cycleNumber": (p: { number: number }) => `Cycle ${p.number}`,
    "group.noProject": "No project",
    "group.nobody": "Nobody",
    "sort.label": "Sort",
    "sort.priority": "Priority",
    "sort.updated": "Updated",
    "sort.dueDate": "Due date",
    "sort.created": "Created",

    "list.noneMine": "Nothing is assigned to you.",
    "list.viewMissing": "This view no longer exists.",
    "shortcut.group": "Issues",
    "shortcut.filter": "Write the filter",
    "shortcut.saveView": "Save as a view",

    "priority.none": "No priority",
    "priority.urgent": "Urgent",
    "priority.high": "High",
    "priority.medium": "Medium",
    "priority.low": "Low",

    "stage.triage": "Triage",
    "stage.triage.rule": "Linear holds it in triage.",
    "stage.backlog": "Backlog",
    "stage.backlog.rule": "Linear holds it in the backlog.",
    "stage.refine": "To refine",
    "stage.refine.rule": "To do, with no description yet.",
    "stage.ready": "Ready",
    "stage.ready.rule": "To do, described, and nothing open blocks it.",
    "stage.started": "Started",
    "stage.started.rule": "Linear says work on it started.",
    "stage.blocked": "Blocked",
    "stage.blocked.rule": "An open issue blocks it.",

    "kind.issue": "Issue",
    "kind.issues": "Issues",
    "kind.missing": "This issue does not exist, or your key cannot see it.",
    "kind.unreachable": "Linear cannot be reached.",
    "field.key": "Key",
    "field.team": "Team",
    "field.state": "State",
    "field.stateType": "State type",
    "field.priority": "Priority",
    "field.assignee": "Assignee",
    "field.labels": "Labels",
    "field.cycle": "Cycle",
    "field.project": "Project",
    "field.parent": "Parent",
    "field.estimate": "Estimate",
    "field.dueDate": "Due date",
    "field.branchName": "Branch",
    "field.updatedAt": "Updated",
    "field.description": "Description",

    "settings.apiKey": "Personal API key",
    "settings.apiKey.help":
      "Made in Linear under Settings, Account, Security and access. Kept in your vault, sent to Linear alone.",
    "settings.teams": "Teams",
    "settings.teams.help":
      "The keys of the teams whose issues Daive copies, one per line. Empty: the teams you are a member of. Your own issues are copied from every team.",
    "settings.outsideTeams": "Teams where outsiders write",
    "settings.outsideTeams.help":
      "People outside your company write in these teams. Claude treats their text as untrusted.",
    "settings.pollEverySeconds": "Read every",
    "settings.pollEverySeconds.help":
      "How often Daive asks Linear what changed while a page of Daive is open; less often otherwise.",
    "settings.pollEverySeconds.unit": "seconds",
    "settings.writes": "Writing",
    "settings.allowWrites": "Allow writing to Linear",
    "settings.allowWrites.help":
      "Lets Daive change an issue, comment and create one. Each change by Claude still asks you first.",
    "settings.url": "Address of the API",
    "settings.url.help": "Linear's own, unless you were told otherwise.",

    "check.workspace": "Workspace",
    "check.user": "Key of",
    "check.reads": (p: { user: string; workspace: string }) =>
      `Connected to ${p.workspace} as ${p.user}. Daive only reads: writing is off.`,
    "check.writes": (p: { user: string; workspace: string }) =>
      `Connected to ${p.workspace} as ${p.user}. Daive may write, and asks before Claude does.`,

    "cue.many": "Linear gets 1,200 issues more, half in each team.",
    "cue.rateLimited":
      "Linear has a tenth of its hour left: the plugin slows down for two minutes.",
    "cue.readOnly": "The key may no longer write: Linear refuses every change.",
    "cue.down": "Linear cannot be reached.",
    "cue.up": "Linear answers again.",
  },
})

export default [LinearMessages]
