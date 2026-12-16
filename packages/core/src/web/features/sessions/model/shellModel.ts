/**
 * The commands I run myself in a session ("Run it myself"), the pure part: what the composer
 * runs after `!`, which blocks of Claude's can be run and what they run, how one ended.
 */
import type { CommandEnd } from "@daive/sdk/contracts"

/**
 * The command of a message that starts with `!`, as in Claude Code (`! pnpm test` → `pnpm test`);
 * `""` for `!` alone; `null` for any other message.
 */
export const composerCommandOf = (text: string): string | null =>
  text.startsWith("!") ? text.slice(1).trim() : null

/** The languages of a block that holds shell commands. */
const SHELL_LANGUAGES: ReadonlySet<string> = new Set(["sh", "bash", "shell", "zsh"])

/** The languages of a terminal session: commands after a `$ ` prompt, their output between. */
const SESSION_LANGUAGES: ReadonlySet<string> = new Set(["console", "shell-session"])

/** A command line's prompt, which is not part of the command: `$ `, or Claude Code's `! `. */
const PROMPT = /^\s*[$!] /

/**
 * What a block of Claude's runs, when it holds shell commands: its text, without the prompts it
 * writes before each line; for a terminal session, only its lines after a `$ `. `null` for any
 * other block, or one with nothing to run. Pure.
 */
export const runnableOf = (language: string | undefined, code: string): string | null => {
  const lines = code.replace(/\n+$/, "").split("\n")
  const name = language?.toLowerCase() ?? ""
  if (SESSION_LANGUAGES.has(name)) {
    const commands = lines.flatMap((line) =>
      /^\s*\$ /.test(line) ? [line.replace(PROMPT, "")] : [],
    )
    return commands.length === 0 ? null : commands.join("\n")
  }
  if (!SHELL_LANGUAGES.has(name)) return null
  const written = lines.filter((line) => line.trim() !== "")
  const prompted = written.length > 0 && written.every((line) => PROMPT.test(line))
  const command = (prompted ? lines.map((line) => line.replace(PROMPT, "")) : lines)
    .join("\n")
    .trim()
  return command === "" ? null : command
}

/**
 * How an end reads (the status of a command I ran): its tone and words, never told by the tone
 * alone. `null`: nothing says how it ended.
 */
export type EndLook =
  | { readonly tone: "success"; readonly key: "shellSucceeded" }
  | { readonly tone: "danger"; readonly key: "shellFailed"; readonly code: number }
  | { readonly tone: "warning"; readonly key: "shellStopped" }
  | { readonly tone: "warning"; readonly key: "shellTimedOut"; readonly minutes: number }
  | { readonly tone: "danger"; readonly key: "shellNotStarted" }

export const endLookOf = (end: CommandEnd | null): EndLook | null => {
  if (end === null) return null
  switch (end._tag) {
    case "Exited":
      return end.code === 0
        ? { tone: "success", key: "shellSucceeded" }
        : { tone: "danger", key: "shellFailed", code: end.code }
    case "Stopped":
      return { tone: "warning", key: "shellStopped" }
    case "TimedOut":
      return { tone: "warning", key: "shellTimedOut", minutes: end.minutes }
    case "NotStarted":
      return { tone: "danger", key: "shellNotStarted" }
  }
}

/**
 * The note Claude Code writes before a `!` command it does not answer: for Claude, not for me
 * (`<local-command-caveat>`).
 */
export const isCommandCaveat = (text: string): boolean => {
  const trimmed = text.trim()
  return trimmed.startsWith("<local-command-caveat>") && trimmed.endsWith("</local-command-caveat>")
}
