import { defineMessages } from "@daive/sdk/i18n"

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
    "refused.settingsLater":
      "My VS Code settings are copied once VS Code runs beside the conversation.",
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
  },
})

export default [VsCodeMessages, CompanionMessages]
