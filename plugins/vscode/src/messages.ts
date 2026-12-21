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
    "refused.notAFolder": (p: { path: string }) => `This is not a folder I can open: ${p.path}`,
    "refused.gone": (p: { path: string }) => `This folder is gone: ${p.path}`,
    "refused.outside": (p: { file: string }) => `This file is outside the folder: ${p.file}`,
    "refused.noEditor": "No VS Code found on this machine.",
    "refused.failed": (p: { program: string }) => `${p.program} didn't open the file.`,
    "refused.besideLater": "VS Code beside the conversation needs code-server",
    "refused.companionLater": "The Daive extension can't be added to VS Code yet.",
    "refused.settingsLater":
      "My VS Code settings are copied once VS Code runs beside the conversation.",
  },
})

export default [VsCodeMessages]
