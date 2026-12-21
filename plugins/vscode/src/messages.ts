import { defineMessages, type Formatters } from "@daive/sdk/i18n"

/** What the VS Code plugin says in Daive, namespace `vscode`. */
export const VsCodeMessages = defineMessages("vscode", {
  en: {
    title: "VS Code",
    "where.label": "Open VS Code",
    "where.auto": "Beside the conversation when code-server is installed",
    "where.beside": "Beside the conversation",
    "where.window": "In its own window",
    "side.open": "Open VS Code",
    "side.close": "Close VS Code",
    "side.openFile": "Open in VS Code",
    "palette.group": "VS Code",
    "palette.folder": (p: { name: string }) => `VS Code: ${p.name}`,
    "settings.mine": "My VS Code",
    "settings.found": (p: { name: string; version: string; program: string }) =>
      p.version === "" ? `${p.name} · ${p.program}` : `${p.name} ${p.version} · ${p.program}`,
    "settings.none": "No VS Code found on this machine.",
    "settings.lookedFor": (p: { programs: string }) => `Looked for: ${p.programs}`,
    "settings.checkAgain": "Check again",
    "settings.loading": "Looking for VS Code",
    "settings.unreadable": "I can't tell which VS Code is on this machine.",
    "beside.missing": "VS Code beside the conversation needs code-server",
    "beside.missingHelp": "It is VS Code served to a browser, free and open source.",
    "beside.openInMine": "Open in my VS Code",
    "beside.starting": "Starting VS Code",
    "beside.slow": "The first start takes longer.",
    "beside.reconnecting": "Reconnecting to VS Code",
    "beside.tooOld": (p: { found: string; needed: string }) =>
      `code-server ${p.found} is too old. Daive needs ${p.needed} or later.`,
    "beside.failed": "VS Code didn't start",
    "beside.notPrepared": "VS Code's profile beside the conversation couldn't be written.",
    "beside.stopped": "VS Code stopped",
    "beside.startAgain": "Start again",
    "beside.copy": "Copy the command",
    "beside.frame": (p: { folder: string }) => `VS Code, ${p.folder}`,
    "side.window": "Open window",
    "side.fullScreen": "Full screen",
    "side.back": "Back to the conversation",
    "side.stop": "Stop VS Code",
    "side.stopConfirm": "Stop it?",
    "side.stopUnsaved": (p: { count: number }, f: Formatters) =>
      `Stop it? ${f.plural(p.count, { one: "1 file is", other: `${f.number(p.count)} files are` })} not saved.`,
    "full.empty": "Open a folder from a session or the palette",
    "settings.beside": "Beside",
    "settings.besideMissing": "code-server is not installed",
    "settings.besideTooOld": (p: { found: string; needed: string }) =>
      `code-server ${p.found} is too old. Daive needs ${p.needed} or later.`,
    "settings.besideStarting": "code-server · Starting",
    "settings.besideRunning": (p: { since: number; windows: number }, f: Formatters) =>
      `code-server · Running since ${f.time(p.since)} · ${f.plural(p.windows, { one: "1 window", other: `${f.number(p.windows)} windows` })}`,
    "settings.besideStopped": "code-server · Stopped",
    "settings.besideStoppedAt": (p: { at: number }, f: Formatters) => `Stopped at ${f.time(p.at)}.`,
    "settings.besideIdle": (p: { at: number }, f: Formatters) =>
      `Stopped at ${f.time(p.at)}, nobody was looking.`,
    "settings.besideFailed": "code-server didn't start",
    "settings.besideStop": "Stop",
    "open.failed": "VS Code didn't open",
    "settings.rendezvous": "Rendezvous",
    "companion.added": "Daive extension added",
    "companion.missing": "The Daive extension is not added",
    "companion.old": "The Daive extension is out of date",
    "companion.add": "Add it",
    "companion.update": "Update it",
    "companion.ask":
      "Add the Daive extension to VS Code? It opens the exact lines and says why Claude wrote them.",
    "companion.outOfDate": "The Daive extension in VS Code is out of date.",
    "companion.addFailed": "The Daive extension wasn't added",
    "ask.added": (p: { session: string }) => `Added to “${p.session}”`,
    "ask.noSession": "No Daive session works in this folder.",
    "ask.notAdded": "Open the session to add these lines",
    "refused.notAFolder": (p: { path: string }) => `This is not a folder I can open: ${p.path}`,
    "refused.gone": (p: { path: string }) => `This folder is gone: ${p.path}`,
    "refused.outside": (p: { file: string }) => `This file is outside the folder: ${p.file}`,
    "refused.noEditor": "No VS Code found on this machine.",
    "refused.failed": (p: { program: string }) => `${p.program} didn't open the file.`,
    "refused.besideLater": "VS Code beside the conversation needs code-server",
    "refused.companionFailed": (p: { program: string }) =>
      `${p.program} didn't add the Daive extension.`,
    "refused.unanswered": "VS Code didn't answer.",
    "refused.notShown": "VS Code couldn't show the file.",
    "problems.count": (p: { count: number }, f: Formatters) =>
      `${f.plural(p.count, { one: "1 problem", other: `${f.number(p.count)} problems` })} on lines Claude wrote`,
    "problems.more": (p: { count: number }, f: Formatters) =>
      f.plural(p.count, { one: "and 1 more", other: `and ${f.number(p.count)} more` }),
    "problems.fix": "Ask Claude to fix them",
    "problems.ask": "Fix these problems on lines you wrote:",
    "settings.mySettings": "My settings",
    "settings.copiedFrom": (p: { name: string; at: number }, f: Formatters) =>
      `Copied from ${p.name} on ${f.date(p.at)}`,
    "settings.notCopied":
      "Copied from my VS Code the first time VS Code starts beside the conversation.",
    "settings.useAgain": "Use my VS Code settings again",
    "settings.copiedNow": (p: { count: number }, f: Formatters) =>
      `${f.plural(p.count, { one: "1 file", other: `${f.number(p.count)} files` })} copied from my VS Code.`,
    "settings.copyFailed": "My VS Code settings weren't copied",
    "refused.noSettings": "I found no VS Code settings to copy on this machine.",
    "refused.settingsFailed": "My VS Code settings couldn't be copied.",
  },
})

/**
 * What the extension says in VS Code, namespace `vscode.companion`: rendered in English into its
 * package (`words.json`, `package.nls.json`), a parameter left as `{name}` for the runtime to fill.
 * Text parameters only.
 */
export const CompanionMessages = defineMessages("vscode.companion", {
  en: {
    description: "Opens the lines Claude wrote, and adds them to my message in Daive.",
    "command.mention": "Daive: Add these lines to my message",
    "command.why": "Daive: Why these lines",
    "command.show": "Daive: Show in the conversation",
    "command.change": "Daive: Show the change",
    "command.ask": "Daive: Ask about these lines",
    "command.back": "Daive: Back to the conversation",
    openDaiveFirst: "Open Daive in a browser first",
    noSession: "No Daive session works in this folder.",
    linesGone: "These lines are gone. This is the file now.",
    "why.head": (p: { turn: string; time: string; title: string }) =>
      `Claude · turn ${p.turn} · ${p.time} · ${p.title}`,
    "why.line": (p: { turn: string; text: string }) => `Claude · turn ${p.turn} · ${p.text}`,
    "why.said": (p: { text: string }) => `“${p.text}”`,
    "why.asked": (p: { text: string }) => `You asked: “${p.text}”`,
    "why.show": "Show in the conversation",
    "why.change": "Show the change",
    "why.ask": "Ask about these lines",
    "why.before": (p: { file: string; turn: string }) => `${p.file} before turn ${p.turn}`,
    "follow.on": "Following Claude",
    "follow.off": "Follow Claude",
    "follow.changed": (p: { file: string }) => `Claude changed ${p.file} while you were editing it`,
    "follow.compare": "Compare",
  },
})

export default [VsCodeMessages, CompanionMessages]
