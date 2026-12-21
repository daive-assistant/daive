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
    "source.opened": "An issue I opened",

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

    "issue.notFound": (p: { key: string }) => `${p.key} does not exist, or your key cannot see it.`,
    "issue.teamMissing": (p: { team: string }) => `Linear has no team ${p.team} here.`,
    "issue.comments.unreachable": "Comments not read: Linear cannot be reached.",
    "issue.comments.limited": "Comments not read: Linear asks to slow down.",
    "issue.comments.failed": "Comments not read: Linear did not give them.",
    "issue.comments": "Comments",
    "issue.comments.none": "No comment yet.",
    "issue.comments.reading": "Reading the comments",
    "issue.comments.readAt": (p: { when: string }) => `Read ${p.when}`,
    "issue.comment.outside": "Outside the workspace",
    "issue.comment.bot": "Integration",
    "issue.subIssues": "Sub-issues",
    "issue.subIssues.done": (p: { done: number; all: number }, f: Formatters) =>
      `${f.number(p.done)} of ${f.number(p.all)} done`,
    "issue.subIssue.elsewhere": "In a team Daive does not copy",
    "issue.description": "Description",
    "issue.noDescription": "No description.",
    "issue.image": "Image, open in Linear",
    "issue.blockedBy": (p: { keys: string }) => `Blocked by ${p.keys}`,
    "issue.parent": (p: { key: string }) => `Sub-issue of ${p.key}`,
    "issue.folder": "Folder",
    "issue.folder.found": (p: { name: string }) => p.name,
    "issue.folder.pick": "Chosen when it starts",
    "issue.folder.none": "No folder is open in Daive.",
    "issue.folder.rule": (p: { filter: string }) => `from “${p.filter}”`,
    "issue.folder.change": "Change",
    "issue.folder.changeTitle": (p: { key: string }) => `Where ${p.key} starts`,
    "issue.folder.folder": "Folder",
    "issue.folder.once": "Only this time",
    "issue.folder.project": (p: { project: string }) => `Always for project ${p.project}`,
    "issue.folder.team": (p: { team: string }) => `Always for team ${p.team}`,
    "issue.folder.noOrigin": "This folder has no origin: it cannot be a rule's.",
    "issue.folder.saved": (p: { filter: string }) => `Issues of “${p.filter}” start there now`,
    "issue.startsFrom": (p: { key: string; state: string; branch: string }) =>
      `Blocked by ${p.key}${p.state === "" ? "" : ` (${p.state})`}. Starts from ${p.branch}, the branch ${p.key} works on.`,
    "issue.startsFromDefault": (p: { key: string; state: string }) =>
      `Blocked by ${p.key}${p.state === "" ? "" : ` (${p.state})`}. Starts from the default branch: ${p.key} has no branch here.`,
    "start.label": "Start",
    "start.stillBefore": (p: { key: string; state: string }) =>
      `${p.key} is still ${p.state} in Linear`,
    "start.move": (p: { state: string }) => `Move to ${p.state}`,
    "start.moved": (p: { key: string; state: string }) => `${p.key} moved to ${p.state}`,
    "folder.nowhere": (p: { repository: string }) =>
      `This issue goes to ${p.repository}, which is not open in Daive.`,
    "folder.refused.filter": "A folder rule needs a filter that reads.",
    "folder.refused.repository": "A folder rule names a repository: a host and a path.",
    "folder.refused.write": (p: { file: string }) =>
      `${p.file} cannot be written. Fix it in the repository.`,
    "field.baseBranch": "Base branch",
    "field.comments": "Comments",
    "hint.baseBranch": "The branch of the open issue that blocks it, else the default branch.",
    "issue.cycle": (p: { number: number }) => `Cycle ${p.number}`,
    "issue.nobody": "Unassigned",
    "issue.openInLinear": "Open in Linear",
    "issue.close": "Close",
    "issue.unreadable": "This issue cannot be read.",
    "palette.group": "Linear issues",
    "palette.open": (p: { key: string }) => `Open ${p.key}`,
    "palette.openInLinear": "Open in Linear",
    "palette.refresh": "Read Linear again",

    "write.off": "Writing to Linear is off.",
    "write.readOnly": (p: { team: string }) => `This key cannot write in ${p.team}.`,
    "write.moved.state": (p: { now: string }) => `Changed in Linear meanwhile: now ${p.now}`,
    "write.moved.assignee": (p: { now: string }) =>
      `Changed in Linear meanwhile: now assigned to ${p.now}`,
    "write.moved.unassigned": "Changed in Linear meanwhile: now unassigned",
    "write.moved.priority": (p: { priority: number }) =>
      `Changed in Linear meanwhile: now ${["no priority", "urgent", "high", "medium", "low"][p.priority] ?? "another priority"}`,
    "write.moved.labels": (p: { now: string }) =>
      p.now === ""
        ? "Changed in Linear meanwhile: now without labels"
        : `Changed in Linear meanwhile: now ${p.now}`,
    "write.moved.description": "Changed in Linear meanwhile: the description was edited",
    "write.unknown": "Not known: Linear did not answer",
    "write.limited": "Linear asks to slow down. Nothing was sent.",
    "write.failed": "Linear refused the change.",
    "write.unread": "Linear could not be read before writing. Nothing was sent.",
    "write.tooMany": (p: { max: number }, f: Formatters) =>
      `Change ${f.number(p.max)} issues at most at once.`,
    "write.done": (p: { count: number }, f: Formatters) =>
      f.plural(p.count, {
        one: "Changed in Linear",
        other: `${f.number(p.count)} issues changed in Linear`,
      }),
    "write.partly": (p: { done: number; all: number }, f: Formatters) =>
      `${f.number(p.done)} of ${f.number(p.all)} issues changed in Linear`,
    "write.none": "Nothing changed in Linear",
    "write.undo": "Undo",
    "write.undone": "Undone in Linear",
    "write.undoFailed": "Not undone: Linear changed meanwhile",

    "picker.state": (p: { count: number }, f: Formatters) =>
      f.plural(p.count, {
        one: "Change the state",
        other: `Change the state of ${f.number(p.count)} issues`,
      }),
    "picker.assignee": (p: { count: number }, f: Formatters) =>
      f.plural(p.count, { one: "Assign", other: `Assign ${f.number(p.count)} issues` }),
    "picker.priority": (p: { count: number }, f: Formatters) =>
      f.plural(p.count, {
        one: "Set the priority",
        other: `Set the priority of ${f.number(p.count)} issues`,
      }),
    "picker.labels": "Labels",
    "picker.search": "Type to search",
    "picker.loading": "Reading what the team offers",
    "picker.unreadable": "What the team offers cannot be read.",
    "picker.apply": "Apply",
    "picker.nobody": "Nobody",
    "picker.me": (p: { name: string }) => `${p.name} (me)`,

    "comment.title": (p: { key: string }) => `Comment on ${p.key}`,
    "comment.placeholder": "Write a comment",
    "comment.send": "Comment",
    "comment.sent": (p: { key: string }) => `Commented on ${p.key}`,
    "comment.empty": "Write a comment first.",
    "comment.leaves": "Sent to Linear as you wrote it.",

    "create.title": "New issue",
    "create.team": "Team",
    "create.titleField": "Title",
    "create.titlePlaceholder": "What should change",
    "create.description": "Description",
    "create.parent": "Sub-issue of",
    "create.parentPlaceholder": "ENG-31",
    "create.send": "Create",
    "create.done": (p: { key: string }) => `Created ${p.key}`,
    "create.noTitle": "Give the issue a title.",
    "create.noTeam": "Linear has no team Daive copies yet.",

    "shortcut.state": "Change the state",
    "shortcut.assignMe": "Assign to me",
    "shortcut.priority": "Set the priority",
    "shortcut.comment": "Comment",
    "shortcut.newIssue": "New issue",
    "list.newIssue": "New issue",
    "palette.newIssue": "New Linear issue",
    cancel: "Cancel",

    "operation.read": "Read an issue",
    "operation.read.output": "Issue",
    "operation.search": "Search issues",
    "operation.search.filter": "Filter",
    "operation.search.limit": "At most",
    "operation.search.issues": "Issues",
    "operation.search.total": "Matching",
    "operation.search.tooMany": (p: { max: number }, f: Formatters) =>
      `Ask for ${f.number(p.max)} issues at most.`,
    "operation.search.invalid": "The filter cannot be read.",
    "operation.comment": "Comment on an issue",
    "operation.comment.body": "Comment",
    "operation.comment.allow": "Comment",
    "operation.update": "Update an issue",
    "operation.update.addLabels": "Labels to add",
    "operation.update.removeLabels": "Labels to remove",
    "operation.update.allow": "Update",
    "operation.update.nothing": "Nothing to change.",
    "operation.update.htmlBlock":
      "The new description adds a line inside an HTML block. Nothing was sent.",
    "operation.update.unknownState": (p: { value: string; team: string }) =>
      `Linear has no state ${p.value} in ${p.team}.`,
    "operation.update.unknownAssignee": (p: { value: string; team: string }) =>
      `${p.value} is not a member of ${p.team}.`,
    "operation.update.unknownPriority": (p: { value: string }) => `${p.value} is not a priority.`,
    "operation.update.unknownLabel": (p: { value: string; team: string }) =>
      `Linear has no label ${p.value} in ${p.team}.`,
    "operation.create": "Create an issue",
    "operation.create.issue": "Issue",
    "operation.create.allow": "Create",
    "operation.moved": (p: { key: string }) =>
      `${p.key} changed in Linear meanwhile. Nothing was sent.`,

    "cue.many": "Linear gets 1,200 issues more, half in each team.",
    "cue.rateLimited":
      "Linear has a tenth of its hour left: the plugin slows down for two minutes.",
    "cue.readOnly": "The key may no longer write: Linear refuses every change.",
    "cue.down": "Linear cannot be reached.",
    "cue.up": "Linear answers again.",
  },
})

export default [LinearMessages]
