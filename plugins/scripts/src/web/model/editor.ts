import { isTextKey, type Text } from "@daive/sdk/contracts"
import { ScriptMessages } from "../../messages.ts"
import type { ScriptFile } from "../../shared/script.ts"
import type { Draft } from "./draft.ts"

/** The editor's two modes: the guided form with the code editor, or the folder in another editor. */
export type EditorMode = "assisted" | "advanced"

/** Where the choice of mode is kept. */
export const MODE_KEY = "daive.scripts.editorMode"

/** The mode kept in storage: assisted unless advanced was chosen. */
export const modeOf = (stored: string | null): EditorMode =>
  stored === "advanced" ? "advanced" : "assisted"

/** The editor's tabs. */
export type Section = "code" | "identity" | "io" | "launch" | "writes" | "secrets"

export const SECTIONS: ReadonlyArray<Section> = [
  "code",
  "identity",
  "io",
  "launch",
  "writes",
  "secrets",
]

/**
 * The fields each section shows an issue on. Identity holds the name, the description, the title,
 * the next-step button, the effects and the timeout; launch the bindings, whether its targets offer
 * it, the workspaces and the placement; writes the functions it may call without asking me; secrets
 * what it may use of my vault.
 */
export const SECTION_FIELDS: Readonly<Record<Section, ReadonlyArray<string>>> = {
  code: ["code"],
  identity: ["name", "description", "title", "button", "effects", "timeout", "isolated"],
  io: ["inputs", "outputs"],
  launch: ["bindings", "inMenus", "workspaces", "placement"],
  writes: ["writes"],
  secrets: ["secrets"],
}

/** Every field a section shows: an issue on any other goes above the tabs. */
export const PLACED: ReadonlyArray<string> = Object.values(SECTION_FIELDS).flat()

/** The first section with an issue on one of its fields. */
export const firstSectionWith = (has: (field: string) => boolean): Section | undefined =>
  SECTIONS.find((one) => SECTION_FIELDS[one].some(has))

/** The fields a new script leaves to its naming dialog. */
export const NAMED_LATER: ReadonlySet<string> = new Set(["name", "description"])

const UNKNOWN = `${ScriptMessages.namespace}.refused.unknown`

/** Whether `text` says the script is not there (anymore). */
export const isUnknown = (text: Text): boolean => isTextKey(text) && text.key === UNKNOWN

/** The first field `next` changed from `current`, as an issue's `at` prefix. */
export const changedField = (current: Draft, next: Draft): string | null => {
  if (current.name !== next.name) return "name"
  if (current.code !== next.code) return "code"
  for (const key of Object.keys(next.file) as ReadonlyArray<keyof ScriptFile>) {
    if (JSON.stringify(current.file[key]) !== JSON.stringify(next.file[key])) return key
  }
  return null
}

/** What the naming dialog asks at a new script's first save. */
export interface Naming {
  readonly name: string
  readonly title: string
  readonly description: string
}

/** `file` with the title the person chose, and the description when they wrote one. */
export const withNaming = (file: ScriptFile, naming: Naming): ScriptFile => {
  const { title: _, ...rest } = file
  return {
    ...(naming.title === "" ? rest : { ...rest, title: naming.title }),
    description: naming.description === "" ? file.description : naming.description,
  }
}
