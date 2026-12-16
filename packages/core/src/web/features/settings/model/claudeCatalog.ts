import type { ClaudeSettingsDocument } from "@daive/sdk/contracts"

/**
 * Settings > Claude: the keys of Claude Code's `settings.json` the tab knows, from the
 * `Settings` type of the Agent SDK (`sdk.d.ts`), each with its section, its control and Claude
 * Code's own default. Pure. A key the catalog does not hold is shown under "Other keys".
 */

export type Json = ClaudeSettingsDocument[string]

export const isObject = (value: unknown): value is Readonly<Record<string, Json>> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

/** The sections of the tab, in the order of its navigation. */
export const SECTIONS = [
  "model",
  "permissions",
  "hooks",
  "env",
  "interface",
  "conversation",
  "tools",
  "other",
  "json",
] as const
export type SectionId = (typeof SECTIONS)[number]

export const isSection = (value: string): value is SectionId =>
  (SECTIONS as ReadonlyArray<string>).includes(value)

/** How a key is changed. */
export type SettingControl =
  /**
   * On or off, `fallback` being Claude Code's default of the key; `inverted` shows on when the key
   * is false (`syntaxHighlightingDisabled` reads "Syntax highlighting in diffs").
   */
  | { readonly kind: "switch"; readonly fallback: boolean; readonly inverted?: boolean }
  /** On or off, Claude Code's default depending on the plan or the install: three choices. */
  | { readonly kind: "tristate" }
  /** A key that only takes one value (`"disable"`): set or absent. */
  | { readonly kind: "flag"; readonly value: string }
  /** One of `options`; a value the file holds outside them is offered too. */
  | { readonly kind: "choice"; readonly options: ReadonlyArray<string>; readonly fallback: string }
  | { readonly kind: "text"; readonly placeholder: string }
  | {
      readonly kind: "number"
      readonly placeholder: string
      readonly min?: number
      readonly max?: number
    }
  | { readonly kind: "list"; readonly placeholder: string }
  /** `model`: the models Daive offers, and the one the file names if it is none of them. */
  | { readonly kind: "model" }
  /** `statusLine`: a command, written `{ type: "command", command }`, its other keys kept. */
  | { readonly kind: "command"; readonly placeholder: string }

export interface SettingSpec {
  /** The setting's name in the messages (`s_<id>`, `s_<id>Help`). */
  readonly id: string
  /** Where it is in the file: `["permissions", "additionalDirectories"]`. */
  readonly path: ReadonlyArray<string>
  readonly section: SectionId
  /** The group of rows it is shown in (`g_<group>` in the messages). */
  readonly group: string
  readonly control: SettingControl
}

const on = (fallback: boolean, inverted = false): SettingControl =>
  inverted ? { kind: "switch", fallback, inverted } : { kind: "switch", fallback }
const tristate: SettingControl = { kind: "tristate" }
const choice = (fallback: string, ...options: ReadonlyArray<string>): SettingControl => ({
  kind: "choice",
  options,
  fallback,
})

const spec = (
  section: SectionId,
  group: string,
  key: string,
  control: SettingControl,
  path: ReadonlyArray<string> = [key],
): SettingSpec => ({ id: key, path, section, group, control })

/**
 * The keys the tab shows as rows. `permissions`, `hooks` and `env` have sections of their own;
 * the keys an organization sets in managed settings (`allowManaged…`, `forceLogin…`) and the
 * plugins and MCP servers are left to "Other keys" and the JSON.
 */
export const SETTINGS: ReadonlyArray<SettingSpec> = [
  // Model and thinking
  spec("model", "model", "model", { kind: "model" }),
  spec("model", "model", "effortLevel", choice("medium", "low", "medium", "high", "xhigh")),
  spec("model", "model", "alwaysThinkingEnabled", on(true)),
  spec("model", "model", "showThinkingSummaries", tristate),
  spec("model", "model", "fastMode", on(false)),
  spec("model", "model", "fastModePerSessionOptIn", on(false)),
  spec("model", "answers", "outputStyle", choice("default", "default", "Explanatory", "Learning")),
  spec("model", "answers", "language", { kind: "text", placeholder: "french" }),
  spec("model", "answers", "agent", { kind: "text", placeholder: "code-reviewer" }),
  // Permissions: what goes with the rules
  spec(
    "permissions",
    "scope",
    "additionalDirectories",
    { kind: "list", placeholder: "~/Documents/notes" },
    ["permissions", "additionalDirectories"],
  ),
  spec("permissions", "scope", "blockReadsOutsideWorkingDirectories", on(false), [
    "permissions",
    "blockReadsOutsideWorkingDirectories",
  ]),
  spec("permissions", "scope", "blockWritesOutsideWorkingDirectories", on(false), [
    "permissions",
    "blockWritesOutsideWorkingDirectories",
  ]),
  spec("permissions", "modes", "useAutoModeDuringPlan", on(true)),
  spec("permissions", "modes", "denyInsteadOfPrompting", on(false), [
    "permissions",
    "denyInsteadOfPrompting",
  ]),
  spec("permissions", "modes", "disableBypassPermissionsMode", { kind: "flag", value: "disable" }, [
    "permissions",
    "disableBypassPermissionsMode",
  ]),
  spec("permissions", "modes", "disableAutoMode", { kind: "flag", value: "disable" }, [
    "permissions",
    "disableAutoMode",
  ]),
  spec("permissions", "modes", "skipDangerousModePermissionPrompt", on(false)),
  spec("permissions", "modes", "skipAutoPermissionPrompt", on(false)),
  // Hooks: the switch above the list
  spec("hooks", "hooks", "disableAllHooks", on(false)),
  // The terminal
  spec(
    "interface",
    "look",
    "theme",
    choice(
      "auto",
      "auto",
      "dark",
      "light",
      "dark-daltonized",
      "light-daltonized",
      "dark-ansi",
      "light-ansi",
    ),
  ),
  spec("interface", "look", "tui", choice("default", "default", "fullscreen")),
  spec("interface", "look", "viewMode", choice("default", "default", "verbose", "focus")),
  spec("interface", "look", "verbose", on(false)),
  spec("interface", "look", "syntaxHighlightingDisabled", on(false, true)),
  spec("interface", "look", "prefersReducedMotion", on(false)),
  spec("interface", "look", "maxProseWidth", { kind: "number", placeholder: "100", min: 40 }),
  spec(
    "interface",
    "look",
    "timeFormat",
    choice("auto", "auto", "12-hour", "24-hour", "24-hour-utc"),
  ),
  spec("interface", "prompt", "editorMode", choice("normal", "normal", "vim")),
  spec("interface", "prompt", "promptSuggestionEnabled", on(true)),
  spec("interface", "prompt", "emojiCompletionEnabled", on(true)),
  spec("interface", "prompt", "spinnerTipsEnabled", on(true)),
  spec("interface", "prompt", "showTurnDuration", on(true)),
  spec("interface", "prompt", "showMessageTimestamps", on(false)),
  spec("interface", "prompt", "todoFeatureEnabled", on(true)),
  spec("interface", "prompt", "autoScrollEnabled", on(true)),
  spec("interface", "prompt", "terminalTitleFromRename", on(true)),
  spec("interface", "prompt", "terminalProgressBarEnabled", on(true)),
  spec("interface", "prompt", "statusLine", {
    kind: "command",
    placeholder: "~/.claude/statusline.sh",
  }),
  spec(
    "interface",
    "notify",
    "preferredNotifChannel",
    choice(
      "auto",
      "auto",
      "terminal_bell",
      "iterm2",
      "iterm2_with_bell",
      "kitty",
      "ghostty",
      "notifications_disabled",
    ),
  ),
  spec("interface", "notify", "inputNeededNotifEnabled", tristate),
  spec("interface", "notify", "agentPushNotifEnabled", tristate),
  spec("interface", "notify", "voiceEnabled", on(false)),
  // Conversation and memory
  spec("conversation", "context", "autoCompactEnabled", on(true)),
  spec("conversation", "context", "precomputeCompactionEnabled", tristate),
  spec("conversation", "context", "idleCompaction", on(true)),
  spec("conversation", "context", "fileCheckpointingEnabled", on(true)),
  spec("conversation", "context", "showClearContextOnPlanAccept", on(false)),
  spec("conversation", "memory", "autoMemoryEnabled", on(true)),
  spec("conversation", "memory", "autoDreamEnabled", tristate),
  spec("conversation", "memory", "claudeMdExcludes", {
    kind: "list",
    placeholder: "**/vendor/**/CLAUDE.md",
  }),
  spec("conversation", "memory", "cleanupPeriodDays", {
    kind: "number",
    placeholder: "30",
    min: 1,
  }),
  spec("conversation", "limits", "autoContinueAtUsageLimit", tristate),
  spec("conversation", "limits", "switchModelsOnFlag", tristate),
  spec(
    "conversation",
    "limits",
    "askUserQuestionTimeout",
    choice("never", "60s", "5m", "10m", "never"),
  ),
  // Git, shell, workflows
  spec("tools", "git", "includeGitInstructions", on(true)),
  spec("tools", "git", "respectGitignore", on(true)),
  spec("tools", "git", "plansDirectory", { kind: "text", placeholder: "~/.claude/plans" }),
  spec("tools", "shell", "defaultShell", choice("bash", "bash", "powershell")),
  spec("tools", "shell", "respondToBashCommands", on(true)),
  spec("tools", "shell", "bashOutputMaxChars", {
    kind: "number",
    placeholder: "30000",
    min: 4000,
    max: 128000,
  }),
  spec("tools", "orchestration", "enableWorkflows", tristate),
  spec(
    "tools",
    "orchestration",
    "workflowSizeGuideline",
    choice("medium", "small", "medium", "large", "unrestricted"),
  ),
  spec("tools", "orchestration", "workflowKeywordTriggerEnabled", on(true)),
  spec(
    "tools",
    "orchestration",
    "teammateMode",
    choice("auto", "auto", "in-process", "tmux", "iterm2"),
  ),
  spec("tools", "orchestration", "enableArtifact", tristate),
  spec("tools", "updates", "autoUpdatesChannel", choice("latest", "latest", "stable", "rc")),
]

/** The groups of a section, in the order of their first row. */
export const groupsOf = (section: SectionId): ReadonlyArray<string> => [
  ...new Set(SETTINGS.filter((one) => one.section === section).map((one) => one.group)),
]

/**
 * The top-level keys a section of the tab shows; the others are under "Other keys". `$schema`
 * only says which schema an editor checks the file against.
 */
const SHOWN = new Set([
  "$schema",
  "permissions",
  "hooks",
  "env",
  ...SETTINGS.filter((one) => one.path.length === 1).map((one) => one.id),
])

/** The keys of the file no section shows, in the file's order. */
export const otherKeysOf = (document: ClaudeSettingsDocument): ReadonlyArray<string> =>
  Object.keys(document).filter((key) => !SHOWN.has(key))

/** The value at `path`, or `undefined`. */
export const valueAt = (
  document: ClaudeSettingsDocument,
  path: ReadonlyArray<string>,
): Json | undefined => {
  let value: Json | undefined = document
  for (const key of path) {
    if (!isObject(value)) return undefined
    value = value[key]
  }
  return value
}

/**
 * The patch that sets `path` to `value`, or removes it for `null`: a top-level key is replaced, a
 * nested one is set in a copy of its parent, whose other keys stay, and an empty parent goes.
 */
export const patchAt = (
  document: ClaudeSettingsDocument,
  path: ReadonlyArray<string>,
  value: Json | null,
): ClaudeSettingsDocument => {
  const [head, ...rest] = path
  if (head === undefined) return {}
  if (rest.length === 0) return { [head]: value }
  const parent = document[head]
  const inner = patchAt(isObject(parent) ? parent : {}, rest, value)
  const next: Record<string, Json> = { ...(isObject(parent) ? parent : {}) }
  for (const [key, one] of Object.entries(inner)) {
    if (one === null) delete next[key]
    else next[key] = one
  }
  return { [head]: Object.keys(next).length === 0 ? null : next }
}

/** Whether the file sets the key, as against Claude Code's default. */
export const isSet = (document: ClaudeSettingsDocument, setting: SettingSpec): boolean =>
  valueAt(document, setting.path) !== undefined

/** Whether a switch shows on: the file's boolean, else the default; `inverted` flips both. */
export const switchOn = (
  document: ClaudeSettingsDocument,
  control: Extract<SettingControl, { kind: "switch" }>,
  path: ReadonlyArray<string>,
): boolean => {
  const value = valueAt(document, path)
  const stored = typeof value === "boolean" ? value : control.fallback
  return control.inverted ? !stored : stored
}

/**
 * The value a switch writes: none when it comes back to Claude Code's default, so that the file
 * keeps only what I chose.
 */
export const switchValue = (
  control: Extract<SettingControl, { kind: "switch" }>,
  shownOn: boolean,
): boolean | null => {
  const stored = control.inverted ? !shownOn : shownOn
  return stored === control.fallback ? null : stored
}

/** The three choices of a tristate: the default, on, off. */
export const TRISTATE = ["@default", "on", "off"] as const
export type Tristate = (typeof TRISTATE)[number]

export const tristateOf = (value: Json | undefined): Tristate =>
  value === true ? "on" : value === false ? "off" : "@default"

export const tristateValue = (chosen: Tristate): boolean | null =>
  chosen === "on" ? true : chosen === "off" ? false : null

/** How a value the tab has no row for reads in "Other keys". */
export type OtherValue =
  | { readonly _tag: "boolean"; readonly value: boolean }
  | { readonly _tag: "text"; readonly value: string }
  | { readonly _tag: "number"; readonly value: number }
  | { readonly _tag: "list"; readonly count: number }
  | { readonly _tag: "object"; readonly count: number }
  | { readonly _tag: "null" }

export const otherValueOf = (value: Json | undefined): OtherValue =>
  typeof value === "boolean"
    ? { _tag: "boolean", value }
    : typeof value === "string"
      ? { _tag: "text", value }
      : typeof value === "number"
        ? { _tag: "number", value }
        : Array.isArray(value)
          ? { _tag: "list", count: value.length }
          : isObject(value)
            ? { _tag: "object", count: Object.keys(value).length }
            : { _tag: "null" }

/** Folds accents and case, for the search. */
export const folded = (text: string): string =>
  text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()

/** Whether a row matches the search: its title, its help or its key, every word somewhere. */
export const matchesSearch = (query: string, ...texts: ReadonlyArray<string>): boolean => {
  const words = folded(query)
    .split(/\s+/)
    .filter((word) => word !== "")
  const haystack = folded(texts.join(" "))
  return words.every((word) => haystack.includes(word))
}
