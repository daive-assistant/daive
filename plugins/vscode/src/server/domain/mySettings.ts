import type { Program } from "../../shared/index.ts"
import { parseJsonc } from "./jsonc.ts"

/**
 * My own VS Code's settings, copied beside the conversation (`user-data/User/`), and what the
 * profile of code-server keeps of Daive's (`user-data/Machine/settings.json`). Pure.
 */

/** What each editor calls its folder of user data. */
export const EDITOR_FOLDERS: Readonly<Record<Program, string>> = {
  code: "Code",
  cursor: "Cursor",
  "code-insiders": "Code - Insiders",
  codium: "VSCodium",
}

/** The files of my editor that are copied, by their names. */
export const COPIED_FILES: ReadonlyArray<string> = ["settings.json", "keybindings.json"]

/** The folder of my editor's snippets, copied file by file. */
export const SNIPPETS = "snippets"

/** The most files of the snippets that are copied, and the most of one file: a net, not a limit. */
export const SNIPPETS_AT_MOST = 200
export const COPIED_AT_MOST = 2 * 1024 * 1024

/**
 * Where `program` keeps my user data under `home`, on macOS then on Linux: the folders that exist
 * are the editor's. Nothing without an absolute home. Windows is not handled.
 */
export const userFoldersOf = (
  program: Program,
  home: string | undefined,
): ReadonlyArray<string> => {
  if (home === undefined || !home.startsWith("/")) return []
  const base = home.replace(/\/+$/, "")
  const name = EDITOR_FOLDERS[program]
  return [`${base}/Library/Application Support/${name}/User`, `${base}/.config/${name}/User`]
}

/** The settings `text` fixes, by name (`workbench.startupEditor`); none when it cannot be read. */
export const fixedKeysOf = (text: string): ReadonlyArray<string> => {
  const value = parseJsonc(text)
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? Object.keys(value)
    : []
}

/**
 * What code-server beside the conversation starts with: the defaults of Daive, except the keys my
 * settings fix. Mine wins whatever the order of the scopes.
 */
export const machineDefaultsOf = (
  defaults: Readonly<Record<string, unknown>>,
  fixed: ReadonlyArray<string>,
): Readonly<Record<string, unknown>> =>
  Object.fromEntries(Object.entries(defaults).filter(([key]) => !fixed.includes(key)))
