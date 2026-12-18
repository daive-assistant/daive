/**
 * What the `daive` command and the server it watches say to each other over Node's IPC channel
 * (`stdio: [..., "ipc"]`): JSON, no Effect, as the command is plain Node. The command asks the
 * server to reload plugins; the server answers what came of each, or asks to be started again.
 * Anything else read on the channel is ignored (`null`). Pure.
 */

/** What came of one plugin asked to reload. `restart`: the command starts the server again. */
export type SwapOutcome = "reloaded" | "kept" | "held" | "failed" | "restart"

const OUTCOMES: ReadonlyArray<SwapOutcome> = ["reloaded", "kept", "held", "failed", "restart"]

/** The files of each plugin that changed, from its folder. */
export type ReloadPlugins = ReadonlyArray<{
  readonly id: string
  readonly files: ReadonlyArray<string>
}>

/** The command asks the server to reload `plugins`. */
export interface ReloadAsked {
  readonly v: 1
  readonly type: "reload"
  readonly id: number
  readonly plugins: ReloadPlugins
}

/**
 * What came of a reload: of the one asked `id`, or `id: null` for a held swap done later. `line`
 * is what the terminal prints, in English.
 */
export interface Reloaded {
  readonly v: 1
  readonly type: "reloaded"
  readonly id: number | null
  readonly outcomes: ReadonlyArray<{
    readonly plugin: string
    readonly outcome: SwapOutcome
    readonly line: string
  }>
}

/** The server asks to be started again: `why` ends the terminal's line. */
export interface RestartAsked {
  readonly v: 1
  readonly type: "restart"
  readonly why: string
}

/**
 * How long the command waits for `Reloaded` before it starts the server again instead: one and a
 * half times what a plugin may take to load (`LOAD_TIMEOUT`).
 */
export const RELOAD_ANSWER_MS = 45_000

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const isStrings = (value: unknown): value is ReadonlyArray<string> =>
  Array.isArray(value) && value.every((item) => typeof item === "string")

const pluginsOf = (value: unknown): ReloadPlugins | null => {
  if (!Array.isArray(value)) return null
  const plugins: Array<{ readonly id: string; readonly files: ReadonlyArray<string> }> = []
  for (const item of value) {
    if (!isRecord(item) || typeof item.id !== "string" || !isStrings(item.files)) return null
    plugins.push({ id: item.id, files: [...item.files] })
  }
  return plugins
}

const outcomesOf = (value: unknown): Reloaded["outcomes"] | null => {
  if (!Array.isArray(value)) return null
  const outcomes: Array<Reloaded["outcomes"][number]> = []
  for (const item of value) {
    if (
      !isRecord(item) ||
      typeof item.plugin !== "string" ||
      typeof item.line !== "string" ||
      !OUTCOMES.includes(item.outcome as SwapOutcome)
    ) {
      return null
    }
    outcomes.push({ plugin: item.plugin, outcome: item.outcome as SwapOutcome, line: item.line })
  }
  return outcomes
}

/** What the server reads of `message`: a `ReloadAsked`, or `null` for anything else. */
export const toServerOf = (message: unknown): ReloadAsked | null => {
  if (!isRecord(message) || message.v !== 1 || message.type !== "reload") return null
  if (typeof message.id !== "number" || !Number.isInteger(message.id)) return null
  const plugins = pluginsOf(message.plugins)
  return plugins === null ? null : { v: 1, type: "reload", id: message.id, plugins }
}

/** What the command reads of `message`: a `Reloaded` or a `RestartAsked`, `null` for anything else. */
export const toCommandOf = (message: unknown): Reloaded | RestartAsked | null => {
  if (!isRecord(message) || message.v !== 1) return null
  if (message.type === "restart") {
    return typeof message.why === "string" ? { v: 1, type: "restart", why: message.why } : null
  }
  if (message.type !== "reloaded") return null
  const id = message.id
  if (id !== null && (typeof id !== "number" || !Number.isInteger(id))) return null
  const outcomes = outcomesOf(message.outcomes)
  return outcomes === null ? null : { v: 1, type: "reloaded", id, outcomes }
}
