import { defineMessages } from "@daive/sdk/i18n"

/** The sentences of the Templates plugin. */
export const TemplatesMessages = defineMessages("templates", {
  en: {
    nav: "Templates",
    "page.title": "Templates",
    "page.description":
      "Views and forms I write in React, and texts in Markdown, alone or with Claude: they take inputs, read what my scripts give, and show in a conversation, in a workflow or in an HTML file.",
    "page.error": "My templates could not be read",
    "page.examples": "Start from an example",

    "new.menu": "New template",
    "new.withClaude": "Create with Claude",
    "new.withClaudeHint": "I say what it shows, Claude writes it",
    "new.blankView": "Blank view",
    "new.blankViewHint": "One input and an empty view, in React",
    "new.blankMarkdown": "Blank Markdown",
    "new.blankMarkdownHint": "One input and a text for what comes next",
    "new.failed": "The draft could not be made",

    "empty.title": "No template yet",
    "empty.description":
      "A template draws data the way I want to read it: a board, a table, a report; or it writes a text from it, for a merge request or a message. Claude writes one with me and shows it in a conversation when I ask.",

    "example.board": "Board of merge requests",
    "example.board.detail": "Columns by state, a card for each merge request",
    "example.report": "Report",
    "example.report.detail": "A summary, the findings by severity, what is next",
    "example.stat": "Numbers at a glance",
    "example.stat.detail": "A few numbers side by side, and how they compare",

    "example.form": "Form",
    "example.form.detail": "A few fields a workflow shows, and reads once I fill them in",
    "example.description": "Merge request description",
    "example.description.detail":
      "A Markdown text with checkboxes and variables, for the next step",

    "draft.fromExample": (p: { name: string }) => `From the example ${p.name}`,
    "draft.fromTemplate": (p: { name: string }) => `A copy of ${p.name}`,
    "draft.discardFailed": "The draft could not be discarded",
    "draft.goneTitle": "This draft is gone",
    "draft.goneDescription": "It was saved as a template, or discarded.",

    "state.compiled": "Compiled",
    "state.never": "Never compiled",
    "state.changed": "Changed since",
    "state.problems": "Has problems",
    "state.ready": "Ready",
    "state.readyHelp": "A run and a conversation read its text as it is now: nothing to compile.",
    "state.compiledHelp": "Conversations show its code as it is now.",
    "state.neverHelp":
      "Not compiled on this machine yet: it is when a conversation first shows it, or when I press Compile.",
    "state.changedHelp": "Conversations show its last compilation, until I compile again.",
    "state.problemsHelp":
      "Something in its folder has to be fixed. Its last compilation still shows.",

    "card.open": (p: { name: string }) => `Open ${p.name}`,
    "card.actions": (p: { name: string }) => `Actions of ${p.name}`,
    "card.noDescription": "No description yet",
    "card.unreadable": "Its template.json cannot be read",
    "card.fromScript": (p: { script: string }) => `Reads the script ${p.script}`,
    "card.fromClaude": "Data given by Claude",
    "card.inputs": (p: { count: number }) =>
      p.count === 0 ? "No input" : p.count === 1 ? "1 input" : `${p.count} inputs`,
    "card.form": "Form",
    "card.markdown": "Markdown",
    "card.compiledAt": "Compiled",
    "card.launch": "Launch",
    "card.launchOf": (p: { name: string }) => `Launch ${p.name}`,
    "card.edit": "Edit",
    "card.editWithClaude": "Edit with Claude",
    "card.duplicate": "Duplicate",
    "card.delete": "Delete",

    "delete.title": (p: { name: string }) => `Delete ${p.name}?`,
    "delete.body": (p: { name: string }) =>
      `Its folder templates/${p.name} goes, with its code and its samples; git still has what I committed. Conversations keep the views they already showed.`,
    "delete.confirm": "Delete",
    "delete.failed": "The template could not be deleted",

    "create.title": "Create with Claude",
    "create.kind": "What it gives",
    "create.view": "View",
    "create.viewHint": "A view, a form or a page I look at, in React",
    "create.markdown": "Markdown",
    "create.markdownHint": "A text the next step of a workflow or a script reads",
    "create.words": "What should it show?",
    "create.wordsMarkdown": "What should it say?",
    "create.wordsMarkdownHelp":
      "What the text is for, what it holds, and what changes from one time to the next. This is my first message.",
    "create.wordsMarkdownPlaceholder":
      "The description of a merge request: the review app, a checkbox per feature, and a table of its variables",
    "create.wordsHelp":
      "What it shows, what I want to pick, and where its data comes from if I know. This is my first message.",
    "create.wordsPlaceholder":
      "A table of my open merge requests by age, the oldest first, with the ones that wait for me on top",
    "create.wordsMissing": "Say what it shows",
    "create.send": "Start",
    "create.about":
      "Claude writes a draft in its own folder, in a conversation beside the editor. Nothing is saved before I save it.",

    "editor.back": "Back to the templates",
    "editor.loading": "Opening the template…",
    "editor.newTitle": "New template",
    "editor.notFoundTitle": "No template here",
    "editor.notFoundDescription":
      "No folder has this name in templates/. It may have been deleted or renamed.",
    "editor.errorTitle": "The template could not be read",
    "editor.save": "Save the template",
    "editor.compile": "Compile",
    "editor.compiledToast": (p: { name: string }) => `${p.name} is compiled`,
    "editor.compileFailed": "It did not compile: its problems are listed.",
    "editor.more": "More actions",
    "editor.export": "Export as HTML",
    "editor.exportHelp": "One file, with what the preview shows now, that opens in any browser.",
    "editor.exportNothing": "The preview shows nothing yet",
    "editor.discard": "Discard the draft",
    "editor.discardTitle": "Discard this draft?",
    "editor.discardBody": "Its files go, with what Claude wrote in them.",
    "editor.settings": "Settings",
    "editor.code": "Code",
    "editor.preview": "Preview",
    "editor.showPreview": "Show the preview",
    "editor.hidePreview": "Hide the preview",
    "editor.files": "Files",
    "editor.addFile": "Add a file",
    "editor.addFileTitle": "Add a file",
    "editor.addFilePath": "Its path",
    "editor.addFileHelp": "Under src/ (.tsx, .ts, .css or .json), or a sample: fixtures/name.json.",
    "editor.addFileBad":
      "A path under src/ ending in .tsx, .ts, .css or .json, or fixtures/name.json",
    "editor.addFileTaken": "This file exists already",
    "editor.addFileAdd": "Add",
    "editor.deleteFile": (p: { path: string }) => `Delete ${p.path}`,
    "editor.deleteFileConfirm": "Delete it",
    "editor.codeOf": (p: { path: string }) => `Code of ${p.path}`,
    "editor.retry": "Try again",
    "editor.conflict": (p: { path: string }) => `${p.path} changed on the disk while I was typing.`,
    "editor.takeTheirs": "Take that version",
    "editor.keepMine": "Keep mine",
    "editor.addSampleHelp": "A sample: fixtures/name.json.",
    "editor.addSampleBad": "A sample is fixtures/name.json",
    "editor.text": "Text",
    "editor.markdownHint": "{{ value }} · {{#if}} · {{#each}}",
    "editor.completions": "What the text can read",
    "editor.saveShortcut": "Save or compile",

    "problems.title": (p: { count: number }) =>
      p.count === 1 ? "1 problem" : `${p.count} problems`,
    "problems.where": (p: { file: string; line: number }) => `${p.file}, line ${p.line}`,

    "settings.label": "Title",
    "settings.labelPlaceholder": "Open merge requests",
    "settings.description": "Description",
    "settings.descriptionHelp":
      "One sentence: what it shows. Claude reads it to pick the right template.",
    "settings.data": "Where its data comes from",
    "settings.dataHelp":
      "One of my scripts gives its outputs, run each time the template is shown. Without one, Claude gives the data.",
    "settings.noScript": "Claude gives it, or a sample",
    "settings.scriptGone": (p: { name: string }) => `${p.name} (not in the project)`,
    "settings.gives": "It gives",
    "settings.givesNothing": "This script declares no output: the view would get nothing.",
    "settings.mapping": "What the script is given",
    "settings.mappingHelp": "Each input of the script takes an input of the template.",
    "settings.mappingNone": "Nothing",
    "settings.inputs": "Inputs",
    "settings.inputsNone": "It takes no input.",
    "settings.inputsHelp": "Written in template.json, where Claude can change them too.",
    "settings.outputs": "Outputs",
    "settings.outputsNone": "None: it is a page, which only shows.",
    "settings.outputsHelp":
      "With outputs it is a form: a workflow shows it, waits for my answer, and reads what it gives.",
    "settings.noScriptMarkdown": "No script: its inputs hold everything",
    "settings.dataHelpMarkdown":
      "One of my scripts gives its outputs, run each time the text is made. Without one, the text reads its inputs alone.",
    "settings.givesNothingMarkdown":
      "This script declares no output: the text can read nothing of it.",
    "settings.outputsMarkdown":
      "Its text, as the output markdown: the next step of a workflow or a script reads it.",
    "settings.openFile": "Open template.json",
    "settings.unreadable": "template.json cannot be read: fix its text first.",

    "preview.sample": "Sample",
    "preview.noSample": "No sample",
    "preview.lastRun": "My last run",
    "preview.keep": "Keep as a sample",
    "preview.keepTitle": "Keep as a sample",
    "preview.keepName": "Its name",
    "preview.keepHelp":
      "Lower case, digits and dashes. It keeps the inputs and the data the preview shows, in fixtures/.",
    "preview.keepReplaces": "It replaces the sample of this name",
    "preview.keepBad": "Lower case, digits and dashes",
    "preview.keepDo": "Keep",
    "preview.run": "Run the script",
    "preview.runHelp": "The preview shows what it gives.",
    "preview.running": "The script is running",
    "preview.runFailed": "The script did not end well: the preview still shows what it had.",
    "preview.openRun": "Open the run",
    "preview.gave": "The form gave",
    "preview.gaveError": "The form ended on an error",
    "preview.inputs": "Inputs",
    "preview.noInputs": "This template takes no input.",
    "preview.compiling": "Compiling",
    "preview.stale": "The code has problems: this is the last version that compiled.",
    "preview.nothing": "Nothing to show yet",
    "preview.nothingDescription": "The preview shows as soon as the code compiles.",
    "preview.failed": "The compiler could not run",

    "markdown.shown": "How the text shows",
    "markdown.rendered": "Rendered",
    "markdown.source": "Markdown",
    "markdown.copy": "Copy the Markdown",
    "markdown.empty": "The text is empty",
    "markdown.emptyHelp": "It holds nothing with these values.",
    "markdown.hasProblems": "The text has problems: a run would not start.",
    "markdown.notMade": "It gives no text with these values",

    "markdown.unclosedTag": "This {{ is never closed: end it with }}",
    "markdown.unknownTag": (p: { tag: string }) =>
      `{{${p.tag}}} is not something a template can hold: a value, #if, else, #each … as …, /if or /each`,
    "markdown.else": "This {{else}} is in no {{#if}}, or it is the second one there",
    "markdown.closesNothing": (p: { tag: string }) => `{{${p.tag}}} closes nothing open here`,
    "markdown.neverClosed": (p: { tag: string; close: string }) =>
      `{{${p.tag}}} is never closed: add {{${p.close}}}`,
    "markdown.tooDeep": (p: { max: number }) => `More than ${p.max} blocks inside one another`,
    "markdown.unknownRef": (p: { ref: string }) => `Nothing is named ${p.ref} here`,
    "markdown.whole": (p: { head: string }) =>
      `${p.head} holds all of them: name one, like ${p.head}.name`,
    "markdown.noData": "It reads no script, so it has no data: use its inputs",
    "markdown.notList": (p: { ref: string }) => `${p.ref} is not a list: {{#each}} needs one`,
    "markdown.nameTaken": (p: { name: string }) =>
      `${p.name} already names something here: give the item another name`,
    "markdown.tooLong": (p: { max: number }) => `Its text is longer than ${p.max} characters`,
    "markdown.tooManyTurns": (p: { max: number }) =>
      `Its {{#each}} have too much to go through: ${p.max} items at most`,

    "complete.inputs": "Its inputs",
    "complete.data": "What its script gives",
    "complete.item": (p: { name: string }) => `Each ${p.name}`,
    "complete.blocks": "Blocks",
    "complete.if": "Only when it holds",
    "complete.else": "Otherwise",
    "complete.each": "Once per item of a list",
    "complete.close": "Closes the block",

    "frame.title": (p: { title: string }) => `View: ${p.title}`,
    "frame.failed": "The view stopped on an error",

    "render.notShown": "Nothing was shown.",
    "render.changed": "The template changed since: this view is as Claude showed it.",
    "render.gone": "The template is gone: this view is as Claude showed it.",
    "render.changedMarkdown": "The template changed since: this text is as Claude showed it.",
    "render.goneMarkdown": "The template is gone: this text is as Claude showed it.",
    "render.openTemplate": "Open the template",
    "render.openRun": "Open the run",

    "save.title": "Save the template",
    "save.name": "Its name",
    "save.nameHelp": "Its folder in templates/. It does not change afterwards.",
    "save.do": "Save",
    "save.saved": (p: { name: string }) => `${p.name} is saved`,

    "tool.list": "Lists my templates",
    "tool.render": "Shows a template",
    "tool.check": "Checks the template",

    "dock.title": "Claude",
    "dock.subtitleDraft": "Writes this draft with me",
    "dock.subtitleTemplate": (p: { name: string }) => `Writes ${p.name} with me`,
    "dock.introDraft":
      "Say what this view shows. Claude writes its files here, the preview follows.",
    "dock.introTemplate":
      "Say what should change. Claude writes the files of this template, the preview follows.",
    "dock.suggestTable": "Make it a table I can sort",
    "dock.suggestInput": "Add an input that filters what it shows",
    "dock.suggestSample": "Write a sample with many rows, and an empty one",
    "dock.suggestExplain": "Explain how this view works",
    "dock.introDraftMarkdown":
      "Say what this text is for. Claude writes its files here, the preview follows.",
    "dock.suggestList": "Go through a list, one line per item",
    "dock.suggestOptional": "Leave a part out when its value is empty",
    "dock.suggestTextInput": "Add an input the text uses",
    "dock.suggestTextSample": "Write a sample with everything, and an empty one",
    "dock.suggestTextExplain": "Explain how this text is made",
    "dock.placeholderMarkdown": "What should this text say?",
    "dock.placeholder": "What should this view show?",
    "dock.failed": "The conversation could not be opened",

    kind: "Template",
    kindPlural: "Templates",
    "output.markdown": "Markdown",
    "form.fill": (p: { title: string }) => `Fill in ${p.title}`,
    "form.read": (p: { title: string }) => `Read ${p.title}`,
    "form.continue": "Continue",
    "form.sending": "Sending my answer",
    "form.sent": "My answer is sent",
    "form.notMine": "The view answered by itself: click its button again",
    "form.issues": "What the form gave is refused",
    "form.loading": "Reading the view",

    "run.dataFailed": (p: { script: string }) => `The script ${p.script} did not give its data`,
    "run.dataTooLarge": "Its data is too large to show: 2 MB at most",
    "run.notCompiled": (p: { reason: string }) => `Its code does not compile: ${p.reason}`,

    "issue.noFile": "template.json is missing",
    "issue.unreadable": (p: { reason: string }) => `template.json cannot be read: ${p.reason}`,
    "issue.noView": "src/index.tsx is missing: it is the view",
    "issue.noText": "src/index.md is missing: it is the text",
    "issue.markdownOutputs":
      "A Markdown template has one output, its text: take outputs out of template.json",
    "issue.link": (p: { path: string }) => `${p.path} is a link: Daive does not follow it`,
    "issue.tooLong": (p: { path: string }) => `${p.path} is too long: 512 KB at most`,
    "issue.tooMany": (p: { max: number }) => `More than ${p.max} files: the others are left out`,
    "issue.labelEmpty": "Give it a title",
    "issue.inputTwice": (p: { name: string }) => `Two inputs are named ${p.name}`,
    "issue.inputType": (p: { name: string }) =>
      `The input ${p.name} has a type a template cannot take`,
    "issue.outputTwice": (p: { name: string }) => `Two outputs are named ${p.name}`,
    "issue.outputType": (p: { name: string }) =>
      `The output ${p.name} has a type a form cannot give`,
    "issue.outputUnknown": (p: { name: string }) =>
      `The form gave ${p.name}, which is not one of its outputs`,
    "issue.notCompiled": "Its code does not compile",
    "issue.mappingUnknown": (p: { from: string }) => `The template has no input named ${p.from}`,
    "issue.scriptUnknown": (p: { name: string }) => `No script is named ${p.name} in this project`,
    "issue.scriptIssues": (p: { name: string }) => `The script ${p.name} has problems of its own`,
    "issue.scriptWrites": (p: { name: string }) =>
      `The script ${p.name} writes without asking: a template only takes the data of one that reads`,
    "issue.scriptInputUnknown": (p: { name: string; input: string }) =>
      `The script ${p.name} has no input named ${p.input}`,
    "issue.scriptInputMissing": (p: { name: string; input: string }) =>
      `The script ${p.name} needs its input ${p.input}`,
    "issue.inputMissing": (p: { name: string }) => `Give a value to ${p.name}`,

    "refused.unknown": (p: { name: string }) => `No template is named ${p.name}`,
    "refused.name": "A name takes lower case letters, digits and dashes",
    "refused.nameTaken": (p: { name: string }) => `templates/${p.name} exists already`,
    "refused.path": (p: { path: string }) => `${p.path} is not a file of a template`,
    "refused.changed": (p: { path: string }) => `${p.path} changed since I read it`,
    "refused.writeFailed": (p: { reason: string }) => `The file could not be written: ${p.reason}`,
    "refused.compiler": (p: { reason: string }) => `The compiler could not run: ${p.reason}`,
    "refused.render": "This view is no longer kept",
    "refused.notWaiting": "This form is no longer waiting for an answer",
    "refused.outputs": "The form gave outputs that are not those it declares",
    "refused.outputsTooLarge": "The form gave too much: 256 KB at most",
    "refused.markdown": "A Markdown template has nothing to compile",
    "refused.issues": "The template has problems to fix first",
    "refused.authorBusy": "Claude is writing this template: wait for the end of its turn",
  },
})

export default [TemplatesMessages]
