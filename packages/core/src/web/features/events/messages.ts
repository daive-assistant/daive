import { defineMessages, type Formatters } from "@daive/sdk/i18n"

/** Tooling › Events, namespace `web.events`: the list, an event given by a plugin, the editor. */
export const EventsWebMessages = defineMessages("web.events", {
  en: {
    title: "Events",
    intro:
      "What happens in my project, that my automations start on: my own events, and those Daive and its plugins record.",

    // The list.
    "list.new": "New event",
    "list.claude": "Create with Claude",
    "list.search": "Name, field or description",
    "list.filter": "Where they come from",
    "list.all": "All",
    "list.mine": "Custom",
    "list.mineGroup": "Custom events",
    "list.error": "My events could not be read",
    "list.kindsError": "The events of Daive and its plugins could not be read",
    "list.noMatch": "No event matches",
    "list.clear": "Clear the filters",
    "list.empty": "No event of mine yet",
    "list.emptyHelp":
      "Name something that happens, a build that ended or a release, record it from a script, a workflow or a session, and start an action on it.",
    "list.unreadable": "Does not read",
    "list.issues": (p: { count: number }, f: Formatters) =>
      p.count === 1 ? "1 problem" : `${f.number(p.count)} problems`,
    "list.more": (p: { count: number }, f: Formatters) => `${f.number(p.count)} more`,
    "list.noField": "No field: its name says it all.",
    "list.uses": (p: { count: number }, f: Formatters) =>
      p.count === 1 ? "Starts 1 automation" : `Starts ${f.number(p.count)} automations`,
    "list.unused": "Starts nothing yet",
    "list.never": "Not recorded yet",
    "list.seen": (p: { count: number; when: string }, f: Formatters) =>
      p.count === 1
        ? `Recorded once, ${p.when}`
        : `Recorded ${f.number(p.count)} times, last ${p.when}`,
    "list.duplicate": "Duplicate",
    "list.duplicateOf": (p: { label: string }) => `Duplicate ${p.label}`,
    "list.discardFailed": (p: { reason: string }) =>
      `The draft could not be thrown away: ${p.reason}`,
    "list.copyOf": (p: { name: string }) => `Copy of ${p.name}`,

    // An event Daive or a plugin records.
    "given.from": (p: { plugin: string }) => `Recorded by ${p.plugin} alone, read only`,
    "given.copyName": "Copy its name",
    "given.duplicate": "Duplicate as mine",
    "given.data": "What it says",
    "given.missing": "This event is not here",
    "given.missingHelp": "The plugin that records it changed, or is no longer in this project.",

    // The editor.
    "editor.loading": "Opening the event",
    "editor.newTitle": "New event",
    "editor.missing": "This event does not exist",
    "editor.missingHelp":
      "It was removed or renamed. What was recorded under its name is still kept.",
    "editor.back": "All events",
    "editor.copyLabel": (p: { label: string }) => `${p.label} (copy)`,
    "editor.identity": "Name",
    "editor.identityHelp": "What happened, as I look for it when I pick an event.",
    "editor.data": "Data",
    "editor.dataHelp":
      "What is said each time it happens. An automation can hold a field to a value, and give any of them to the action it starts.",
    "editor.label": "Label",
    "editor.labelPlaceholder": "Build finished",
    "editor.description": "Description",
    "editor.descriptionHelp": "One sentence of when it happens. Claude reads it too.",
    "editor.descriptionPlaceholder": "A build of the project ended, well or not",
    "editor.name": "File name",
    "editor.nameHelp": "Lower case letters, digits and _.",
    "editor.nameFollows": "It follows the label until I change it.",
    "editor.renamed": (p: { count: number }, f: Formatters) =>
      p.count === 1
        ? "The automation on it will no longer start: I pick its new name there."
        : `The ${f.number(p.count)} automations on it will no longer start: I pick its new name there.`,
    "editor.fileIs": "In my project:",
    "editor.create": "Create the event",
    "editor.save": "Save",
    "editor.idleHint": "A label is enough",
    "editor.saved": "Event saved",
    "editor.createFailed": "The draft could not be made on disk",
    "editor.retry": "Try again",
    "editor.broken": "This file is not an event",
    "editor.brokenDraft": "What the draft says does not read. Claude can fix it.",
    "editor.discardDraft": "Throw the draft away",
    "editor.goneTitle": "This draft is gone",
    "editor.goneHelp": "It was thrown away, or saved from another tab.",

    // How it is recorded, what starts on it, the last times.
    "record.title": "Record it",
    "record.from": "Record it from",
    "record.script": "Script",
    "record.workflow": "Workflow",
    "record.claude": "Claude",
    "record.scriptHelp": () =>
      "In a script, or in a code step of a workflow. Made a tool, the script lets Claude record it too.",
    "record.workflowHelp": () =>
      "Add the step “Record an event”, pick this one, and fill its fields from the steps before.",
    "record.claudeHelp": (p: { name: string }) =>
      `In any session, I ask for it by its name, ${p.name}: Claude records it with its tool core_record_event.`,
    "uses.title": "Starts",
    "uses.none": "No automation starts on it yet.",
    "uses.start": "Start an action on it",
    "uses.off": "Off",
    "last.title": "Last recorded",
    "last.none": "Not recorded yet, or longer ago than Daive keeps events.",
    "last.see": "See where",

    // Its removal.
    "delete.action": "Delete",
    "delete.title": (p: { label: string }) => `Delete ${p.label}?`,
    "delete.body": (p: { count: number }, f: Formatters) =>
      p.count === 0
        ? "Its file is removed, and what records it is refused from then on. No automation starts on it."
        : p.count === 1
          ? "Its file is removed, and what records it is refused from then on. The automation on it will no longer start."
          : `Its file is removed, and what records it is refused from then on. The ${f.number(p.count)} automations on it will no longer start.`,
    "delete.done": (p: { label: string }) => `${p.label} deleted`,

    // Claude beside the editor.
    "claude.title": "Write it with Claude",
    "claude.draft": "Writes this draft as we talk",
    "claude.event": (p: { name: string }) => `Edits ${p.name}`,
    "claude.introDraft": "Tell me what happens. I write the event and you see it here.",
    "claude.introEvent": "Tell me what to change. I write it in the file and you see it here.",
    "claude.suggestBuild": "A build that ended: its branch, how it ended, how many tests failed",
    "claude.suggestRelease": "A release: its version, its environment, who asked for it",
    "claude.suggestScript": "Something one of my scripts finds out",
    "claude.suggestExplain": "Explain this event",
    "claude.suggestDescribe": "Describe every field for Claude",
    "claude.suggestCheck": "What could be missing for my automations?",
    "claude.placeholder": "What happens?",
    "claude.failed": "Claude could not be opened",
  },
})
