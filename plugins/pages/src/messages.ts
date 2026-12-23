import { defineMessages } from "@daive/sdk/i18n"

/** The sentences of the Pages plugin. */
export const PagesMessages = defineMessages("pages", {
  en: {
    nav: "Pages",
    "nav.all": "All pages",
    "nav.create": "Create a page",

    "list.title": "Pages",
    "list.about":
      "My own pages in Daive: a form that launches one of my scripts, or a view of what one reads.",
    "list.error": "I could not read my pages.",
    "list.create": "Create a page",
    "list.empty": "No page yet",
    "list.emptyHelp":
      "A page is mine from end to end: what it shows, and the script it launches when I send its form. I say what I need, Claude writes it.",
    "list.menu": "In the menu",
    "list.targets": "On a target",
    "list.on": (p: { kind: string }) => `Opens on: ${p.kind}`,
    "list.form": "Form",
    "list.view": "View",
    "list.script": (p: { name: string }) => `Script ${p.name}`,
    "list.actions": (p: { name: string }) => `Actions of ${p.name}`,

    "page.kind": "Page",
    "page.loading": "Opening the page",
    "page.notFound": "Page not found",
    "page.notFoundHelp": "No page has this name: it may have been renamed or deleted.",
    "page.back": "See all pages",
    "page.retry": "Try again",
    "page.broken": "This page cannot open.",
    "page.inputs": "This page is missing what it shows.",
    "page.notCompiled": "The view of this page does not compile.",
    "page.needsTarget": (p: { kind: string }) =>
      `This page opens on a target (${p.kind}): I open it from the actions menu of one.`,

    "form.going": "My last answers are still being worked on: I wait for them, or stop their run.",
    "form.notMine":
      "The page sent its form by itself: nothing was launched. I send it with a click.",
    "form.refused": "My answers do not fit: nothing was launched.",
    "form.sending": "Launching",

    "data.reading": "Reading the data",
    "data.refresh": "Refresh",
    "data.run": "Read the data",
    "data.again": "Try again",
    "data.toRun": (p: { script: string }) => `This page shows what the script ${p.script} reads.`,
    "data.notApproved": (p: { script: string }) =>
      `This page shows what the script ${p.script} reads. I have not approved it as it is on this machine: it runs only if I launch it.`,
    "data.refused": "This page cannot read its data: its script lacks something.",

    "run.title": "What I launched",
    "run.data": "The data of this page",
    "run.reading": "Data of this page",
    "run.starting": "Starting",
    "run.open": "See the run",
    "run.lost": "I could not follow the run.",
    "run.failed": "The script failed.",
    "run.interrupted": "The run was cut by a restart of Daive.",
    "run.stopped": "The run was stopped.",
    "run.noOutput": "Done.",

    "edit.withClaude": "Modify with Claude",
    "edit.settings": "Settings of the page",
    "edit.failed": "I could not open a working copy of the page.",

    "delete.title": (p: { name: string }) => `Delete the page ${p.name}?`,
    "delete.body": "Its template and its script stay: only the page goes.",
    "delete.confirm": "Delete the page",
    "delete.failed": "I could not delete the page.",

    "create.title": "Create a page",
    "create.about":
      "I say what the page is for. Claude writes what it shows and the script behind it, and I see it as it comes.",
    "create.words": "What should this page do?",
    "create.wordsHelp":
      "What I fill in or see, what happens when I send it, and where it opens: the menu, or a merge request, an issue…",
    "create.wordsMissing": "I say what the page should do.",
    "create.placeholder": "A form to…",
    "create.ideas": "Examples",
    "create.ideaFormLabel": "A form",
    "create.ideaForm":
      "A form with a title, a description and a priority, that launches a script which answers with a short summary of what I asked.",
    "create.ideaTargetLabel": "On a merge request",
    "create.ideaTarget":
      "A page that opens from a merge request, with its title filled in: I write a note, and the script gives back a message to send to the reviewers.",
    "create.ideaBoardLabel": "A view",
    "create.ideaBoard":
      "A page without a form that shows what Daive can work on here, read again each time I open it.",
    "create.send": "Create with Claude",
    "create.failed": "I could not start the conversation.",
    "create.byHand": "Use a template and a script I have",
    "create.handTitle": "New page",

    "settings.about": "What the page shows, what it launches, and where it opens.",

    "fields.title": "Title",
    "fields.description": "Description",
    "fields.descriptionHelp": "One sentence: what the page is for.",
    "fields.icon": "Icon",
    "fields.color": "Color",
    "fields.target": "Where it opens",
    "fields.targetHelp": "From the menu, or from the actions menu of a target, with its data.",
    "fields.menu": "From the menu",
    "fields.onTarget": (p: { kind: string }) => `From a target: ${p.kind}`,
    "fields.view": "What it shows",
    "fields.viewHelp": "One of my templates: a form, or a view that only shows.",
    "fields.viewOwn": "It becomes a template of mine when I save.",
    "fields.viewInDraft": "Written in this draft",
    "fields.pickView": "Pick a template",
    "fields.aForm": "Form",
    "fields.aView": "View without a form",
    "fields.script": "Its script",
    "fields.scriptHelp": "Launched with my answers when I send the form.",
    "fields.scriptData": "It runs when the page opens, and gives the view its data.",
    "fields.scriptOwn": "It becomes a script of mine when I save.",
    "fields.scriptInDraft": "Written in this draft",
    "fields.noScript": "None",
    "fields.name": "Name",
    "fields.nameHelp": "The name of its file, in the pages folder of the project.",

    "inputs.title": "What the view is given",
    "inputs.help": "Each input of the template: a field of the target, or a value I write.",
    "inputs.value": "A value I write",
    "inputs.valueOf": (p: { name: string }) => `Value of ${p.name}`,
    "inputs.sameName": (p: { field: string }) => `The target's field ${p.field}`,
    "inputs.nothing": "Nothing",
    "inputs.default": "Its default value",
    "scriptInputs.title": "What the script is given",
    "scriptInputs.helpForm": "Each input of the script takes one of my answers.",
    "scriptInputs.helpView": "Each input of the script takes one of the view's.",
    "scriptInputs.sameName": (p: { name: string }) => `${p.name}, of the same name`,
    "scriptInputs.target": "What the target gives it",
    "scriptInputs.nothing": "Nothing",
    "scriptInputs.default": "Its default value",

    "draft.new": "New page",
    "draft.of": (p: { name: string }) => `Changes of ${p.name}`,
    "draft.preview": "Preview",
    "draft.settings": "Settings",
    "draft.script": "Script",
    "draft.tabs": "Parts of the page",
    "draft.more": "More actions",
    "draft.issues": "Before I can save it:",
    "draft.noScript": "No script yet",
    "draft.noScriptHelp":
      "Claude writes the one this page launches, or I pick one of mine in Settings.",
    "draft.scriptHelp":
      "The script as Claude writes it. It runs with my rights: I read it before I launch it.",
    "draft.scriptWrites": (p: { writes: string }) =>
      `It says it writes without asking me: ${p.writes}. Saving does not approve it: its first launch asks me.`,
    "draft.scriptMine": (p: { name: string }) =>
      `This page launches my script ${p.name}, which I change in Scripts.`,
    "draft.unreadable": "The page's file does not read",
    "draft.unreadableHelp": "I ask Claude to fix it.",
    "draft.notWritten": "I could not write the draft.",
    "draft.discard": "Discard the draft",
    "draft.discardTitle": "Discard this draft?",
    "draft.discardNew": "What Claude and I wrote here is lost.",
    "draft.discardCopy": "The page stays as it was: only these changes are lost.",
    "draft.discardFailed": "I could not discard the draft.",
    "draft.goneTitle": "Draft not found",
    "draft.goneHelp": "This draft was saved or discarded.",
    "draft.error": "I could not read the draft.",

    "preview.empty": "The page shows here as Claude writes it",
    "preview.emptyHelp":
      "I say what it should do in the conversation, or pick a template in Settings.",
    "preview.form": "A preview on sample data: sending the form launches nothing.",
    "preview.view": "A preview on sample data.",
    "preview.sample": "Sample",
    "preview.answer": "What the script would be given:",

    "save.do": "Save the page",
    "save.changes": "Save the changes",
    "save.title": "Save the page",
    "save.about":
      "The page takes its place in Daive, its template and its script with it. Saving launches nothing.",
    "save.nameHelp": "The name of its files: the page, its template and its script.",
    "save.notYet": "Something is still missing: the list says what.",
    "save.saved": (p: { name: string }) => `Page saved: ${p.name}`,
    "save.failed": "I could not save the page.",

    "dock.title": "Page with Claude",
    "dock.subtitleNew": "New page",
    "dock.subtitlePage": (p: { name: string }) => `Changes of ${p.name}`,
    "dock.introNew":
      "I say what the page is for. Claude writes what it shows and its script, and I see it beside.",
    "dock.introPage":
      "I say what to change. Claude works on a copy: the page moves only when I save.",
    "dock.suggestForm": "Make a form that launches a script with my answers",
    "dock.suggestBoard": "Make a view of what my merge requests are waiting for",
    "dock.suggestTarget": "Make a page that opens from a merge request",
    "dock.suggestField": "Add a field to the form",
    "dock.suggestResult": "Give back a clearer result",
    "dock.suggestExplain": "Explain what the script does",
    "dock.placeholder": "What should this page do?",
    "dock.failed": "I could not open the conversation.",

    "tool.findParts": "Look at what a page can use",
    "tool.check": "Check the page",

    "issue.titleEmpty": "The page has no title.",
    "issue.noView": "The page shows nothing yet: it needs a template.",
    "issue.viewUnknown": (p: { name: string }) => `No template is named ${p.name}.`,
    "issue.viewIssues": "Its template has a problem of its own.",
    "issue.viewMarkdown": "A page shows a view in React: a Markdown template is a text.",
    "issue.targetUnknown": (p: { kind: string }) =>
      `The project knows no kind of target ${p.kind}.`,
    "issue.inputUnknown": (p: { name: string }) => `The template has no input ${p.name}.`,
    "issue.inputNoTarget": (p: { name: string }) =>
      `The input ${p.name} takes a field of the target, and the page opens on none.`,
    "issue.fieldUnknown": (p: { name: string; field: string }) =>
      `The input ${p.name} takes ${p.field}, which the target does not have.`,
    "issue.fieldType": (p: { name: string; field: string }) =>
      `The input ${p.name} cannot take ${p.field}: their types differ.`,
    "issue.inputMissing": (p: { name: string }) => `Nothing gives the input ${p.name} its value.`,
    "issue.formAlone": "A form needs a script to send my answers to.",
    "issue.scriptUnknown": (p: { name: string }) => `No script is named ${p.name}.`,
    "issue.scriptIssues": (p: { name: string }) => `The script ${p.name} has a problem of its own.`,
    "issue.dataTwice":
      "The template already names the script of its data: the page cannot name another.",
    "issue.dataWrites": (p: { name: string }) =>
      `The script ${p.name} writes, and it would run each time the page opens: a page without a form only reads.`,
    "issue.scriptInputUnknown": (p: { name: string; input: string }) =>
      `The script ${p.name} has no input ${p.input}.`,
    "issue.scriptInputMissing": (p: { name: string; input: string }) =>
      `Nothing gives the script ${p.name} its input ${p.input}.`,
    "issue.answerUnknown": (p: { input: string; from: string }) =>
      `The script's input ${p.input} takes ${p.from}, which the view does not give.`,
    "issue.answerType": (p: { input: string; from: string }) =>
      `The script's input ${p.input} cannot take ${p.from}: their types differ.`,
    "issue.answerMissing": (p: { input: string }) => `${p.input}: an answer is missing.`,
    "issue.name": (p: { name: string }) =>
      `${p.name} is not a name a page can have: lower case letters, digits and dashes.`,
    "issue.unreadable": (p: { reason: string }) => `The file does not read: ${p.reason}`,

    "refused.unknown": (p: { name: string }) => `No page is named ${p.name}.`,
    "refused.unreadable": (p: { name: string }) => `The file of the page ${p.name} does not read.`,
    "refused.name": "Lower case letters, digits and dashes, 64 at most.",
    "refused.taken": (p: { name: string }) => `A page is already named ${p.name}.`,
    "refused.changed": "The page changed since I opened it: I open it again to see it as it is.",
    "refused.issues": "The page cannot be saved as it is.",
    "refused.write": (p: { reason: string }) => `The file could not be written: ${p.reason}`,
    "refused.view": "The page has no view to show.",
    "refused.target": "The page does not open on this kind of target.",
    "refused.targetGone": "The target was not found.",
    "refused.field": (p: { field: string }) =>
      `The field ${p.field} of the target could not be read.`,
  },
})

export default [PagesMessages]
