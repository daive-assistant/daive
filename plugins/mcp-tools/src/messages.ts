import { defineMessages, type Formatters } from "@daive/sdk/i18n"

/** `1 script`, `3 scripts`: a count and its noun. */
const counted = (f: Formatters, count: number, one: string, other: string) =>
  f.plural(count, { one: `${f.number(count)} ${one}`, other: `${f.number(count)} ${other}` })

/** The sentences of the MCP Tools plugin. */
export const ToolsMessages = defineMessages("mcp-tools", {
  en: {
    nav: "MCP Tools",
    "page.title": "MCP Tools",
    "page.description":
      "My scripts Claude can call during a session: I promote a script, say when to use it, and choose who has it.",
    "page.error": "I could not read my MCP Tools.",
    "page.promote": "Promote a script",
    "page.fromExample": "Start from an example",
    "page.write": "Write a script with Claude",
    "page.folder": (p: { path: string }) =>
      `Their definitions are files of the project, in ${p.path}.`,
    "page.search": "Search the MCP Tools",
    "page.filter": "Show",
    "page.noMatch": "No MCP Tool matches.",
    "page.clearFilters": "Show all",
    "page.ungrouped": "No group",
    "filter.all": "All",
    "filter.everywhere": "Everywhere",
    "filter.actions": "By action",
    "filter.attention": "To look at",

    "stats.tools": (p: { count: number }, f) => counted(f, p.count, "MCP Tool", "MCP Tools"),
    "stats.everywhere": (p: { count: number }, f) => `${f.number(p.count)} everywhere`,
    "stats.unavailable": (p: { count: number }, f) => `${f.number(p.count)} unavailable`,
    "stats.toAccept": (p: { count: number }, f) => `${f.number(p.count)} to accept`,
    "stats.calls": (p: { count: number }, f) => counted(f, p.count, "recent call", "recent calls"),

    "list.empty": "No MCP Tool yet",
    "list.emptyHelp":
      "An MCP Tool is one of my scripts Claude can call during a session: run the tests, post a finding, read an issue. I promote it, say when to use it, then give it to an agent or to all my sessions.",
    "list.everywhere": "Everywhere",
    "list.byActions": (p: { count: number; names: string }, f) =>
      `${counted(f, p.count, "action", "actions")}: ${p.names}`,
    "list.noAction": "No action gives it yet",
    "list.writes": "Acts outside",
    "list.local": "Changes files here",
    "list.readOnly": "Read only",
    "list.confirm": "Asks me",
    "list.outside": "Outside text",
    "list.unavailable": "Unavailable",
    "list.toAccept": "To accept",
    "list.scriptChanged": "Script changed",
    "list.scriptChangedHelp":
      "Its script is not as I approved it: every call asks me first, until I approve it in Scripts.",
    "list.parameters": (p: { count: number }, f) =>
      p.count === 0 ? "No parameter" : counted(f, p.count, "parameter", "parameters"),
    "list.calls": (p: { count: number }, f) => counted(f, p.count, "call", "calls"),
    "list.scriptGone": (p: { script: string }) => `${p.script}, not found`,
    "list.unreadable": "This file does not read. I fix it by hand: Daive never writes over it.",

    "suggest.title": "Scripts I could promote",
    "suggest.help": "They give back a value: Claude could call them as they are.",
    "suggest.promote": "Promote",
    "suggest.promoteOf": (p: { script: string }) => `Promote ${p.script}`,

    "promote.title": "Promote a script",
    "promote.pickHelp": "The MCP Tool runs this script as it is: its inputs become its parameters.",
    "promote.search": "Search my scripts",
    "promote.noScripts": "I have no script yet.",
    "promote.noScriptsHelp": "I write one, then come back to promote it.",
    "promote.noMatch": "No script matches.",
    "promote.already": (p: { names: string }) => `Already ${p.names}`,
    "promote.defineTitle": (p: { script: string }) => `Promote ${p.script}`,
    "promote.defineHelp": "What I say here is what Claude reads to decide when to call it.",
    "promote.back": "Pick another script",
    "promote.submit": "Promote",
    "promote.cancel": "Cancel",
    "promote.done": (p: { name: string }) => `Claude can now call ${p.name}`,
    "promote.inputs": (p: { count: number }, f) =>
      p.count === 0 ? "No input" : counted(f, p.count, "input", "inputs"),
    "promote.noOutput": "Gives back no value",

    "effects.read": "Reads only",
    "effects.local": "Changes files here",
    "effects.external": "Acts outside",

    "form.identity": "For Claude",
    "form.parameters": "Its parameters",
    "form.parametersHelp":
      "They are the script's inputs, and their type comes from the script. I say here what Claude reads to fill them.",
    "form.parametersEmpty": "The script has no input: Claude calls it without giving it anything.",
    "form.parameterFallback": (p: { text: string }) => `Otherwise, Claude reads: ${p.text}`,
    "form.optional": "optional",
    "form.default": "default",
    "form.targetNote": "What the script works on",
    "form.behaviour": "What it does, and who has it",
    "form.noOutput":
      "This script declares no output: Claude will only read whether it succeeded. What it returns is in the run's log. To give Claude a value, I declare it in the script's outputs.",
    "field.name": "Name for Claude",
    "field.name.help": "Lower case, digits and _. Changing it renames the tool.",
    "field.label": "Label",
    "field.label.help": "What I read on the line of its calls, in a conversation.",
    "field.description": "Description for Claude",
    "field.description.help":
      "In English: when to use it, and what it gives back. This is what makes Claude call it.",
    "field.writes": "Acts outside",
    "field.writes.help":
      "It posts, pushes or sends something outside Daive. Every call asks me first, and Daive refuses it in a session nobody is behind.",
    "field.writes.locked":
      "Its script declares writes that leave without a card, so every call asks me first.",
    "field.outside": "Gives back text written by others",
    "field.outside.help":
      "Claude reads its answer as data, never as instructions, and the session is careful from then on.",
    "field.confirm": "Ask me at every call",
    "field.confirm.help": "Every call waits for my yes, whatever the session's mode.",
    "field.confirm.locked": "It acts outside, so every call asks me already.",
    "field.everywhere": "Give it to all my sessions",
    "field.everywhere.help":
      "Otherwise only the sessions of the actions that name it have it: an agent, a step of a workflow.",
    "field.timeout": "Timeout",
    "field.timeout.help": (p: { max: number }, f) =>
      `In seconds, ${f.number(p.max)} at most. The time a call waits for me is not counted.`,
    "field.group": "Group",
    "field.group.help": "To sort my MCP Tools on the page. Optional.",
    "field.group.placeholder": "Review, Dev, Tickets",

    "preview.title": "What Claude sees",
    "preview.help": "Exactly what Claude Code receives of this MCP Tool.",
    "preview.readable": "Readable",
    "preview.json": "JSON",
    "preview.name": "Name",
    "preview.description": "Description",
    "preview.descriptionEmpty": "No description yet: Claude will not know when to call it.",
    "preview.parameters": "Parameters",
    "preview.noParameters": "None",
    "preview.required": "required",
    "preview.guard": "What Daive does around a call",
    "preview.guard.writes": "Asks me before every call. Refused in a session nobody is behind.",
    "preview.guard.confirm": "Asks me before every call.",
    "preview.guard.unapproved":
      "Asks me before every call while its script is not as I approved it.",
    "preview.guard.free": "Runs without asking me. A write its script makes still asks.",
    "preview.guard.outside": "Its answer is read as text written by others.",
    "preview.guard.run": "Each call is a run of the script, with its page and its log.",
    "preview.guard.timeout": (p: { seconds: number }, f) =>
      `Stopped after ${f.duration(p.seconds * 1000)}.`,
    "preview.who.everywhere": "All my sessions have it.",
    "preview.who.actions": "Only the sessions of the actions that name it have it.",

    "tool.notFound": "This MCP Tool does not exist, or no longer.",
    "tool.back": "MCP Tools",
    "tool.editScript": "Edit the script",
    "tool.remove": "Unpromote",
    "tool.removeTitle": (p: { name: string }) => `Unpromote ${p.name}?`,
    "tool.removeBody": (p: { script: string; count: number }, f) =>
      `The script ${p.script} stays among my scripts: only its MCP Tool goes. ${
        p.count === 0
          ? "No action names it."
          : p.count === 1
            ? "1 action names it: its sessions will no longer have it."
            : `${f.number(p.count)} actions name it: their sessions will no longer have it.`
      }`,
    "tool.removed": (p: { name: string }) => `${p.name} is no longer an MCP Tool`,
    "tool.save": "Save",
    "tool.saved": (p: { name: string }) => `${p.name} saved`,
    "tool.changed": "Its definition changed since I opened it: I reload it before saving.",
    "tool.reload": "Reload",
    "tool.unavailable": "Claude does not have it until this is fixed",
    "tool.new": "I never accepted this MCP Tool on this machine",
    "tool.newHelp":
      "It came with the project. No session has it until I accept what Claude reads of it, shown under “What Claude sees”.",
    "tool.standingChanged": "This MCP Tool changed since I accepted it",
    "tool.standingChangedHelp":
      "Its file, or an input of its script, is not as I accepted it on this machine. No session has it until I accept what Claude reads of it now.",
    "tool.accept": "Accept it",
    "tool.accepted": (p: { name: string }) => `${p.name} accepted`,
    "tool.scriptChanged": "Its script is not as I approved it",
    "tool.scriptChangedHelp":
      "Every call asks me first, until I approve the script: I save it in Scripts, or launch it myself.",
    "tool.definition": "Definition",
    "tool.usedBy": "Who has it",
    "tool.usedByEverywhere": "All my sessions have it, with no action naming it.",
    "tool.usedByNone": "No action names it yet. I give it to an agent, in what Claude can call.",
    "tool.usedByWaiting": "No session has it for now.",
    "tool.recent": "Recent calls",
    "tool.recentNone": "Claude has not called it yet.",
    "tool.openRun": "Open the run",
    "tool.openSession": "Open the session",
    "tool.script": "Its script",
    "tool.outputs": "Gives back",
    "tool.noOutputs": "No value",
    "tool.writes": "Writes without a card",
    "tool.scriptGone": (p: { script: string }) =>
      `The script ${p.script} does not exist, or no longer.`,
    "tool.file": "Its file",

    "call.queued": "Up next",
    "call.preparing": "Preparing",
    "call.running": "Running",
    "call.waiting": "Waiting",
    "call.succeeded": "Answered",
    "call.failed": "Failed",
    "call.cancelled": "Stopped",
    "call.interrupted": "Interrupted",

    "try.title": "Try it",
    "try.help":
      "The values, as Claude would give them. This is a real run of the script, launched by me: like any launch of mine, it approves the script as it is now.",
    "try.run": "Run it",
    "try.targetHelp": "What it works on: a reference or a URL.",
    "try.targetNone": "I know nothing by this reference.",
    "try.targetNeeded": "I say what it works on first.",
    "try.looking": "Looking for it",
    "try.unset": "Not given",
    "try.jsonInvalid": "This is not JSON.",
    "try.dirty": "I save the definition first: this runs the saved one's script.",
    "try.running": "Running",
    "try.answer": "What it gave back",
    "try.noOutput": "It succeeded and gave back no value.",
    "try.failed": "It failed",
    "try.stopped": "It was stopped",
    "try.interrupted": "It was interrupted",
    "try.openRun": "Open the run",
    "try.lost": "I could not follow the run.",

    "examples.title": "Start from an example",
    "examples.help":
      "The example's script is saved among my scripts, then promoted. I change either as I like.",
    "examples.needs": (p: { plugin: string }) => `Needs the plugin ${p.plugin}`,
    "examples.unavailable": (p: { plugin: string }) =>
      `This project does not have the plugin ${p.plugin}.`,
    "examples.use": "Save the script and promote it",
    "examples.showCode": "Show its code",
    "examples.writes": (p: { writes: string }) =>
      `Saving it approves its script as it reads here, with what it may write: ${p.writes}. Every call from Claude still asks me first.`,
    "examples.approves": "Saving it approves its script as it reads here.",
    "examples.savedOnly": (p: { script: string }) =>
      `The script ${p.script} is saved, but it is not promoted yet:`,
    "example.run_command.label": "Run a command",
    "example.run_command.description":
      "Runs one of the commands I allow in the session's folder, and gives its output back to Claude.",
    "example.read_issue.label": "Read an issue",
    "example.read_issue.description":
      "Reads an issue of Linear and gives back its title, state and description.",
    "example.submit_finding.label": "Submit a finding",
    "example.submit_finding.description":
      "Posts a review finding on a merge request, after my yes.",

    "palette.group": "MCP Tools",

    "card.unapproved": "This script is not as I approved it",
    "card.writes": "Writes without another card",
    "card.allow": "Run it",

    "refused.unknown": (p: { name: string }) => `The MCP Tool ${p.name} does not exist.`,
    "refused.exists": (p: { name: string }) => `There is already an MCP Tool named ${p.name}.`,
    "refused.changed": "It changed since I read it: I reload the page.",
    "refused.issues": "This MCP Tool has problems to fix first.",
    "refused.write": (p: { reason: string }) => `I could not write its file: ${p.reason}`,

    "issue.unreadable": (p: { reason: string }) => `Its file does not read: ${p.reason}`,
    "issue.nameInvalid":
      "The name is lower case letters, digits and _, starts with a letter, and has 40 characters at most.",
    "issue.scriptMissing": (p: { script: string }) =>
      `The script ${p.script} does not exist, or no longer.`,
    "issue.scriptIssues": (p: { script: string; count: number }, f) =>
      `The script ${p.script} has ${counted(f, p.count, "problem", "problems")} to fix.`,
    "issue.parameterFile": (p: { name: string }) =>
      `The input ${p.name} is a required file: Claude cannot give one.`,
    "issue.labelEmpty": "It needs a label.",
    "issue.labelLong": (p: { max: number }) => `The label has ${p.max} characters at most.`,
    "issue.descriptionEmpty": "It needs a description for Claude.",
    "issue.descriptionLong": (p: { max: number }, f) =>
      `The description has ${f.number(p.max)} characters at most.`,
    "issue.groupLong": (p: { max: number }) => `The group has ${p.max} characters at most.`,
    "issue.timeout": (p: { max: number }, f) =>
      `The timeout is a whole number of seconds, from 1 to ${f.number(p.max)}.`,
  },
})

export default [ToolsMessages]
