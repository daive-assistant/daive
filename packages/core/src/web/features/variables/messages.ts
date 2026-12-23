import { defineMessages, type Formatters } from "@daive/sdk/i18n"

/** Tooling › Variables, namespace `web.variables`: the list and the editor. */
export const VariablesWebMessages = defineMessages("web.variables", {
  en: {
    title: "Variables",
    intro:
      "The constants of my project: written once, shared through git, and used by my scripts, agents and workflows.",

    // The list.
    "list.new": "New variable",
    "list.search": "Name, description or value",
    "list.error": "The variables could not be read",
    "list.noMatch": "No variable matches",
    "list.clear": "Clear the search",
    "list.empty": "No variable yet",
    "list.emptyHelp":
      "Write once what my scripts, agents and workflows share: the people of a team, a channel, a threshold. Never a secret: those stay in the settings of the plugins.",
    "list.unreadable": "Does not read",
    "list.issues": (p: { count: number }, f: Formatters) =>
      p.count === 1 ? "1 problem" : `${f.number(p.count)} problems`,
    "list.toApprove": "To approve",
    "list.waiting": (p: { count: number }, f: Formatters) =>
      p.count === 1
        ? "The value of 1 variable is not one I approved on this machine. What uses it asks me again before it writes or starts alone."
        : `The values of ${f.number(p.count)} variables are not ones I approved on this machine. What uses them asks me again before it writes or starts alone.`,
    "list.uses": (p: { count: number }, f: Formatters) =>
      p.count === 1 ? "Used by 1 action" : `Used by ${f.number(p.count)} actions`,
    "list.unused": "Not used yet",

    // The editor.
    "editor.loading": "Opening the variable",
    "editor.newTitle": "New variable",
    "editor.missing": "This variable does not exist",
    "editor.missingHelp": "It was removed or renamed. What uses it no longer starts.",
    "editor.back": "All variables",
    "editor.broken": "This file is not a variable",
    "editor.fileIs": "In my project:",
    "editor.identity": "Name",
    "editor.identityHelp": "What my code and my instructions call it.",
    "editor.name": "Name",
    "editor.nameHelp": "Letters and digits, a lower case letter first.",
    "editor.renamed": (p: { names: string }) =>
      `What uses it keeps the old name, and no longer starts until I change it there: ${p.names}.`,
    "editor.description": "Description",
    "editor.descriptionPlaceholder": "Who reviews the backend",
    "editor.type": "Type",
    "editor.typeHelp": "What the value is, or one of the schemas, which it then follows.",
    "editor.typeLabel": "The value is",
    "editor.value": "Value",
    "editor.valueHelp":
      "Everyone with the project reads it, and git keeps it: no password, no token.",
    "editor.mode": "How I give the value",
    "editor.mode.form": "Form",
    "editor.mode.json": "JSON",
    "editor.modeUnread": "This text is not JSON yet: I fix it, or drop it.",
    "editor.valueName": "Value",
    "editor.fine": "This value fits",
    "editor.unread": "This text is not JSON yet, so it cannot be saved.",
    "editor.drop": "Drop my text",
    "editor.create": "Create the variable",
    "editor.save": "Save",
    "editor.idleHint": "A name and a value are enough",
    "editor.saved": "Variable saved",
    "editor.savedNext": "Variable saved. What starts from now on reads the new value.",

    // My yes to a value someone else wrote.
    "approve.title": "This value is not one I approved on this machine",
    "approve.new": "It came with the project, from git or from a hand edit.",
    "approve.changed": "It changed since I last approved it, from git or from a hand edit:",
    "approve.typeOnly": "Its type changed since I last approved it. Its value is the same.",
    "approve.until":
      "Until I approve it, the scripts that use it count as changed, the writes I allowed to workflows ask again, and agents read it as text written by others.",
    "approve.action": "Approve",
    "approve.done": (p: { name: string }) => `${p.name} approved on this machine`,

    // How it is used, and by what.
    "use.title": "How I use it",
    "use.code": "In a script, or a code step of a workflow",
    "use.reference": "In an agent, or a step of a workflow",
    "use.copy": "Copy",
    "use.unnamed": "Give it a name to see how.",
    "uses.title": "Used by",
    "uses.none": "Nothing uses it yet.",
    "uses.loading": "Reading what uses it",
    "uses.help": "A run reads the value when it starts, and keeps it to its end.",

    // Its removal.
    "delete.action": "Delete",
    "delete.title": (p: { name: string }) => `Delete ${p.name}?`,
    "delete.unused": "Its file is removed. Nothing uses it.",
    "delete.unknown": "Its file is removed. What uses it no longer starts.",
    "delete.used": "Its file is removed. What uses it no longer starts until I change it there:",
    "delete.done": (p: { name: string }) => `${p.name} deleted`,
  },
})
