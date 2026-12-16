import { type ClaudeSettingsDocument, isSecretEnvName } from "@daive/sdk/contracts"

/**
 * Settings > Claude: what the rows read from Claude Code's user `settings.json` and the
 * changes they send. Pure. A row changes its top-level key only; every other key stays.
 */

type Json = ClaudeSettingsDocument[string]

const isObject = (value: unknown): value is Readonly<Record<string, Json>> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

/**
 * The choice that leaves a key out of the file: Claude Code's own default. Not `""` (a select
 * cannot offer it) nor `default` (a permission mode of its own).
 */
export const CLAUDE_DEFAULT = "@default"

/** The choices of a select: the default, the known ones, and the saved one if it is none of them. */
export const choicesWith = (saved: string, known: ReadonlyArray<string>): ReadonlyArray<string> => [
  CLAUDE_DEFAULT,
  ...known,
  ...(saved === CLAUDE_DEFAULT || known.includes(saved) ? [] : [saved]),
]

/** The rule lists of `permissions`, in the order shown. */
export const RULE_LISTS = ["allow", "ask", "deny"] as const
export type RuleList = (typeof RULE_LISTS)[number]

export interface Permissions {
  readonly defaultMode: string
  readonly allow: ReadonlyArray<string>
  readonly ask: ReadonlyArray<string>
  readonly deny: ReadonlyArray<string>
}

const textsOf = (value: Json | undefined): ReadonlyArray<string> =>
  Array.isArray(value) ? value.filter((one): one is string => typeof one === "string") : []

export const permissionsOf = (document: ClaudeSettingsDocument): Permissions => {
  const permissions = isObject(document.permissions) ? document.permissions : {}
  return {
    defaultMode:
      typeof permissions.defaultMode === "string" ? permissions.defaultMode : CLAUDE_DEFAULT,
    allow: textsOf(permissions.allow),
    ask: textsOf(permissions.ask),
    deny: textsOf(permissions.deny),
  }
}

/**
 * The patch of `permissions` with `change`: an empty list or the default mode leaves its key out,
 * the other keys of `permissions` (`additionalDirectories`…) stay, an empty `permissions` goes.
 */
export const permissionsPatch = (
  document: ClaudeSettingsDocument,
  change: Partial<Permissions>,
): ClaudeSettingsDocument => {
  const next: Record<string, Json> = isObject(document.permissions)
    ? { ...document.permissions }
    : {}
  if (change.defaultMode !== undefined) {
    if (change.defaultMode === CLAUDE_DEFAULT) delete next.defaultMode
    else next.defaultMode = change.defaultMode
  }
  for (const list of RULE_LISTS) {
    const rules = change[list]
    if (rules === undefined) continue
    if (rules.length === 0) delete next[list]
    else next[list] = [...rules]
  }
  return { permissions: Object.keys(next).length === 0 ? null : next }
}

/** A variable of `env` as the form edits it. */
export interface EnvRow {
  readonly name: string
  readonly value: string
}

/** The variables of `env` the browser sees (the hidden ones are not in the document). */
export const envRowsOf = (document: ClaudeSettingsDocument): ReadonlyArray<EnvRow> =>
  isObject(document.env)
    ? Object.entries(document.env).map(([name, value]) => ({
        name,
        value: typeof value === "string" ? value : JSON.stringify(value),
      }))
    : []

/** A variable's name as Claude Code passes it: letters, digits and `_`, not starting with a digit. */
export const isEnvName = (name: string): boolean => /^[A-Za-z_][A-Za-z0-9_]*$/.test(name)

/** What is wrong with the rows: an empty or wrong name, or a name given twice. */
export type EnvProblem =
  | { readonly _tag: "badName"; readonly name: string }
  | { readonly _tag: "twice"; readonly name: string }

export const envProblemOf = (
  rows: ReadonlyArray<EnvRow>,
  hidden: ReadonlyArray<string>,
): EnvProblem | null => {
  const seen = new Set(hidden)
  for (const row of rows) {
    const name = row.name.trim()
    if (!isEnvName(name)) return { _tag: "badName", name }
    if (seen.has(name)) return { _tag: "twice", name }
    seen.add(name)
  }
  return null
}

/**
 * The change of `env` from the rows: the visible variables in the patch, a new one whose name
 * looks secret apart (`secrets`), never sent back to the browser. The hidden ones stay on the
 * server unless `secrets` names them.
 */
export const envChange = (
  rows: ReadonlyArray<EnvRow>,
): {
  readonly patch: ClaudeSettingsDocument
  readonly secrets: Readonly<Record<string, string>>
} => {
  const env: Record<string, Json> = {}
  const secrets: Record<string, string> = {}
  for (const row of rows) {
    const name = row.name.trim()
    if (isSecretEnvName(name)) secrets[name] = row.value
    else env[name] = row.value
  }
  return { patch: { env: Object.keys(env).length === 0 ? null : env }, secrets }
}

/** The rows the file shows once `rows` are saved: names trimmed, the secret ones hidden. */
export const visibleRowsOf = (rows: ReadonlyArray<EnvRow>): ReadonlyArray<EnvRow> =>
  rows
    .map((row) => ({ name: row.name.trim(), value: row.value }))
    .filter((row) => !isSecretEnvName(row.name))

/** Whether the rows differ from the saved variables. */
export const envDirty = (rows: ReadonlyArray<EnvRow>, saved: ReadonlyArray<EnvRow>): boolean =>
  rows.length !== saved.length ||
  rows.some((row, at) => row.name.trim() !== saved[at]?.name || row.value !== saved[at]?.value)

/** The document as the JSON editor shows it. */
export const documentText = (document: ClaudeSettingsDocument): string =>
  JSON.stringify(document, null, 2)

/** What the editor's text is: a document, or where it does not parse (`line` from 1). */
export type EditedDocument =
  | { readonly _tag: "Document"; readonly document: ClaudeSettingsDocument }
  | { readonly _tag: "NotJson"; readonly line: number | null }
  | { readonly _tag: "NotObject" }

export const editedDocumentOf = (text: string): EditedDocument => {
  if (text.trim() === "") return { _tag: "Document", document: {} }
  try {
    const parsed: unknown = JSON.parse(text)
    return isObject(parsed) ? { _tag: "Document", document: parsed } : { _tag: "NotObject" }
  } catch (error) {
    const message = error instanceof Error ? error.message : ""
    const line = /line (\d+)/.exec(message)?.[1]
    const position = /position (\d+)/.exec(message)?.[1]
    return {
      _tag: "NotJson",
      line:
        line !== undefined
          ? Number(line)
          : position !== undefined
            ? text.slice(0, Number(position)).split("\n").length
            : null,
    }
  }
}
