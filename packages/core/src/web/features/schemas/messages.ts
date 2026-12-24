import { defineMessages, type Formatters } from "@daive/sdk/i18n"

/** Tooling › Schemas, namespace `web.schemas`: the list, a schema given by a plugin, the editor. */
export const SchemasWebMessages = defineMessages("web.schemas", {
  en: {
    title: "Schemas",
    intro:
      "The shapes I give to the inputs and outputs of my agents, scripts and workflows: mine, and those that come with Daive and its plugins.",

    // The list.
    "list.new": "New schema",
    "list.claude": "Create with Claude",
    "list.search": "Name, field or value",
    "list.filter": "Where they come from",
    "list.all": "All",
    "list.mine": "Custom",
    "list.mineGroup": "Custom schemas",
    "list.from": (p: { plugin: string }) => `From ${p.plugin}`,
    "list.error": "My schemas could not be read",
    "list.catalogError": "The schemas of the plugins could not be read",
    "list.noMatch": "No schema matches",
    "list.clear": "Clear the filters",
    "list.empty": "No schema of mine yet",
    "list.emptyHelp":
      "Describe a shape once, a finding or a customer, then pick it as the type of any input or output.",
    "list.unreadable": "Does not read",
    "list.issues": (p: { count: number }, f: Formatters) =>
      p.count === 1 ? "1 problem" : `${f.number(p.count)} problems`,
    "list.more": (p: { count: number }, f: Formatters) => `${f.number(p.count)} more`,
    "list.uses": (p: { count: number }, f: Formatters) =>
      p.count === 1 ? "Used in 1 place" : `Used in ${f.number(p.count)} places`,
    "list.unused": "Not used yet",
    "list.unfit": (p: { count: number }, f: Formatters) =>
      p.count === 1 ? "1 place no longer fits" : `${f.number(p.count)} places no longer fit`,
    "list.duplicate": "Duplicate",
    "list.duplicateOf": (p: { label: string }) => `Duplicate ${p.label}`,
    "list.of": (p: { of: string; label: string }) => `${p.of}: ${p.label}`,
    "list.discardFailed": (p: { reason: string }) =>
      `The draft could not be thrown away: ${p.reason}`,
    "editor.copyLabel": (p: { label: string }) => `${p.label} (copy)`,
    "list.copyOf": (p: { name: string }) => `Copy of ${p.name}`,

    // A schema given by a plugin or by Daive.
    "given.from": (p: { plugin: string }) => `Given by ${p.plugin}, read only`,
    "given.copyName": "Copy its name",
    "given.duplicate": "Duplicate to edit",
    "given.shape": "What it holds",
    "given.view": "Show as",
    "given.fields": "Fields",
    "given.json": "JSON",
    "given.key": "Key",
    "given.keyNone": "its id",
    "given.label": "Label",
    "given.labelNone": "none",
    "given.missing": "This schema is not here",
    "given.missingHelp": "The plugin that gave it changed, or is no longer in this project.",

    // The editor.
    "editor.loading": "Opening the schema",
    "editor.newTitle": "New schema",
    "editor.missing": "This schema does not exist",
    "editor.missingHelp": "It was removed or renamed. What uses it keeps the shape it had.",
    "editor.back": "All schemas",
    "editor.identity": "Name",
    "editor.identityHelp": "What I look for when I give a type to an input or an output.",
    "editor.shape": "Shape",
    "editor.shapeHelp": "What a value holds. As fields or as a JSON Schema: both say the same.",
    "editor.label": "Label",
    "editor.labelPlaceholder": "Review finding",
    "editor.description": "Description",
    "editor.descriptionHelp": "One sentence. Claude reads it too.",
    "editor.descriptionPlaceholder": "One problem found in a code review",
    "editor.name": "File name",
    "editor.nameHelp": "Lower case letters, digits and _.",
    "editor.nameFollows": "It follows the label until I change it.",
    "editor.items": "Its items",
    "editor.itemsHelp":
      "What a relation to this schema keeps of an item, and what I read when I pick one.",
    "editor.keyField": "Key",
    "editor.keyFieldHelp": "Its own for each item: a required line of text, or a whole number.",
    "editor.keyAutomatic": "An id Daive gives",
    "editor.labelField": "Shown as",
    "editor.labelFieldHelp": "What an item is called in the lists where I pick one.",
    "editor.labelAutomatic": (p: { field: string }) => `Automatic: ${p.field}`,
    "editor.labelNone": "Automatic",
    "editor.renamed": (p: { count: number }, f: Formatters) =>
      p.count === 1
        ? "The place that uses it will no longer follow it: it keeps the shape it has."
        : `The ${f.number(p.count)} places that use it will no longer follow it: they keep the shape they have.`,
    "editor.fileIs": "In my project:",
    "editor.create": "Create the schema",
    "editor.save": "Save",
    "editor.idleHint": "A label and one field are enough",
    "editor.saved": "Schema saved",
    "editor.savedUnfit": "Schema saved. Some of what uses it no longer fits: see Used by.",
    "editor.createFailed": "The draft could not be made on disk",
    "editor.retry": "Try again",
    "editor.broken": "This file is not a schema",
    "editor.brokenDraft": "What the draft says does not read. Claude can fix it.",
    "editor.discardDraft": "Throw the draft away",
    "editor.goneTitle": "This draft is gone",
    "editor.goneHelp": "It was thrown away, or saved from another tab.",

    // Its value, its uses.
    "try.title": "Try a value",
    "try.help": "An example to change: it says at once what the schema refuses.",
    "try.label": "A value of the schema",
    "try.fine": "This value fits",
    "try.reset": "Back to the example",
    "try.nothing": "Add a field to see an example.",
    "uses.title": "Used by",
    "uses.none": "Nothing uses it yet. Pick it as the type of an input or an output.",
    "uses.input": (p: { at: string }) => `Input ${p.at}`,
    "uses.output": (p: { at: string }) => `Output ${p.at}`,
    "uses.field": (p: { at: string }) => `Field ${p.at}`,
    "uses.whole": "The whole schema",
    "uses.of": (p: { schema: string; place: string }) => `${p.schema}: ${p.place}`,
    "uses.help": "Each one follows this schema: a change here changes them at once.",

    // What no longer fits a schema that changed.
    "unfit.title": (p: { count: number }, f: Formatters) => `No longer fits (${f.number(p.count)})`,
    "unfit.help":
      "A schema they use changed, and they were made for what it said before. Change what they do with it, then mark it as checked in their editor.",

    // Its removal.
    "delete.action": "Delete",
    "delete.title": (p: { label: string }) => `Delete ${p.label}?`,
    "delete.body": (p: { count: number }, f: Formatters) =>
      p.count === 0
        ? "Its file is removed. Nothing uses it."
        : p.count === 1
          ? "Its file is removed. The place that uses it keeps the shape it had."
          : `Its file is removed. The ${f.number(p.count)} places that use it keep the shape they had.`,
    "delete.done": (p: { label: string }) => `${p.label} deleted`,

    // Claude beside the editor.
    "claude.title": "Write it with Claude",
    "claude.draft": "Writes this draft as we talk",
    "claude.schema": (p: { name: string }) => `Edits ${p.name}`,
    "claude.introDraft":
      "Tell me what a value is, or paste an example. I write the schema and you see it here.",
    "claude.introSchema": "Tell me what to change. I write it in the file and you see it here.",
    "claude.suggestFinding":
      "A finding of a code review: the file, the line, how serious it is, what is wrong",
    "claude.suggestInvoice": "An invoice: its number, its customer, its lines and its total",
    "claude.suggestScript": "The shape one of my scripts gives as output",
    "claude.suggestExplain": "Explain this schema",
    "claude.suggestDescribe": "Describe every field for Claude",
    "claude.suggestCheck": "What could be missing or too loose?",
    "claude.placeholder": "What does it describe?",
    "claude.failed": "Claude could not be opened",
  },
})
