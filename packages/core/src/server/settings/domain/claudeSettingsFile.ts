import { type ClaudeSettingsDocument, isSecretEnvName } from "@daive/sdk/contracts"

/**
 * Claude Code's user `settings.json` as Settings > Claude reads and writes it. Not a
 * file of Daive's home: no `version`, Claude Code writes it too, and every key Daive does not know
 * stays as it is.
 */

type Json = ClaudeSettingsDocument[string]

export const CLAUDE_SETTINGS_FILE_NAME = "settings.json"

/** What the file holds, read. */
export type ParsedClaudeSettings =
  | { readonly _tag: "Missing" }
  | { readonly _tag: "Present"; readonly document: ClaudeSettingsDocument }
  | { readonly _tag: "Broken"; readonly line: number | null; readonly notObject: boolean }

const isObject = (value: unknown): value is ClaudeSettingsDocument =>
  typeof value === "object" && value !== null && !Array.isArray(value)

/** The line, from 1, at which `JSON.parse` gave up on `text`, from its message. */
export const failedLineOf = (text: string, message: string): number | null => {
  const line = /line (\d+)/.exec(message)
  if (line?.[1] !== undefined) return Number(line[1])
  const position = /position (\d+)/.exec(message)
  if (position?.[1] !== undefined) {
    const at = Math.min(Number(position[1]), text.length)
    return text.slice(0, at).split("\n").length
  }
  // The text ended before the value did: the last line.
  return /end of (?:JSON|data) input/i.test(message) ? text.split("\n").length : null
}

/** The file's text (`null`: no file) as a document. An empty file is an empty object. */
export const parseClaudeSettings = (text: string | null): ParsedClaudeSettings => {
  if (text === null) return { _tag: "Missing" }
  if (text.trim() === "") return { _tag: "Present", document: {} }
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch (error) {
    const message = error instanceof Error ? error.message : ""
    return { _tag: "Broken", line: failedLineOf(text, message), notObject: false }
  }
  return isObject(parsed)
    ? { _tag: "Present", document: parsed }
    : { _tag: "Broken", line: null, notObject: true }
}

/** The document as Claude Code writes it: two spaces, a final new line. */
export const formatClaudeSettings = (document: ClaudeSettingsDocument): string =>
  `${JSON.stringify(document, null, 2)}\n`

/** The secret values of `env` (a string under a name that looks secret), in the file's order. */
export const secretsOf = (document: ClaudeSettingsDocument): ReadonlyMap<string, string> => {
  const env = document.env
  const secrets = new Map<string, string>()
  if (!isObject(env)) return secrets
  for (const [name, value] of Object.entries(env)) {
    if (isSecretEnvName(name) && typeof value === "string") secrets.set(name, value)
  }
  return secrets
}

/** The document the browser may see: `env` without its secret values, and their names. */
export const maskClaudeSettings = (
  document: ClaudeSettingsDocument,
): { readonly shown: ClaudeSettingsDocument; readonly hidden: ReadonlyArray<string> } => {
  const secrets = secretsOf(document)
  if (secrets.size === 0 || !isObject(document.env)) return { shown: document, hidden: [] }
  const env = Object.fromEntries(
    Object.entries(document.env).filter(([name]) => !secrets.has(name)),
  )
  const hidden = [...secrets.keys()]
  // Every variable hidden: no `env` to show (the hidden ones come back on a save all the same).
  if (Object.keys(env).length === 0) {
    const { env: _hidden, ...rest } = document
    return { shown: rest, hidden }
  }
  return { shown: { ...document, env }, hidden }
}

/**
 * The document to write from `next`, one the browser made from a masked one: the secret values of
 * `previous` come back, in their place, unless `secrets` sets (a text) or removes (`null`) them;
 * a variable `next` gives a value of its own keeps it. An `env` left empty is removed.
 */
export const unmaskClaudeSettings = (
  next: ClaudeSettingsDocument,
  previous: ClaudeSettingsDocument | null,
  secrets: Readonly<Record<string, string | null>>,
): ClaudeSettingsDocument => {
  const kept = previous === null ? new Map<string, string>() : secretsOf(previous)
  if (kept.size === 0 && Object.keys(secrets).length === 0) return next
  const nextEnv: Readonly<Record<string, Json>> = isObject(next.env) ? next.env : {}
  const previousEnv: Readonly<Record<string, Json>> =
    previous !== null && isObject(previous.env) ? previous.env : {}
  const order = [
    ...new Set([...Object.keys(previousEnv), ...Object.keys(nextEnv), ...Object.keys(secrets)]),
  ]
  const env: Record<string, Json> = {}
  for (const name of order) {
    const set = secrets[name]
    if (set === null) continue
    if (set !== undefined) env[name] = set
    else if (name in nextEnv) env[name] = nextEnv[name] as Json
    else {
      const secret = kept.get(name)
      if (secret !== undefined) env[name] = secret
    }
  }
  if (Object.keys(env).length === 0) {
    const { env: _dropped, ...rest } = next
    return rest
  }
  // `env` keeps its place among the keys when `next` has it.
  return { ...next, env }
}

/** `document` with each top-level key of `patch` replaced, or removed when `null`. */
export const patchClaudeSettings = (
  document: ClaudeSettingsDocument,
  patch: ClaudeSettingsDocument,
): ClaudeSettingsDocument => {
  const patched: Record<string, Json> = { ...document }
  for (const [key, value] of Object.entries(patch)) {
    if (value === null) delete patched[key]
    else patched[key] = value
  }
  return patched
}
