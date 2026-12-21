/**
 * A command run in my own shell (`ShellCommands.ts`: "Run it myself" in a session, the checks of
 * a run), the pure part: the shell it runs in, and what Daive keeps of what it printed.
 */

/** How a command is started: a program and its arguments. */
export interface ShellCall {
  readonly command: string
  readonly args: ReadonlyArray<string>
}

/**
 * How `command` runs in my own shell, `shell` being my `$SHELL`: as a login shell, so that it gets
 * my environment as a new terminal would (zsh is interactive too, which reads `~/.zshrc`; bash
 * would complain of having no terminal). Claude writes POSIX commands: another shell (fish) gives
 * way to `/bin/sh`. Without `$SHELL` (the sandbox, the tests), a plain `/bin/sh` reads no profile.
 */
export const shellCallOf = (shell: string | undefined, command: string): ShellCall => {
  if (shell === undefined || shell === "") return { command: "/bin/sh", args: ["-c", command] }
  switch (shell.slice(shell.lastIndexOf("/") + 1)) {
    case "zsh":
      return { command: shell, args: ["-l", "-i", "-c", command] }
    case "bash":
      return { command: shell, args: ["-l", "-c", command] }
    default:
      return { command: "/bin/sh", args: ["-l", "-c", command] }
  }
}

const ESCAPES =
  // biome-ignore lint/suspicious/noControlCharactersInRegex: the escape sequences are what it removes.
  /\u001b\[[0-?]*[ -/]*[@-~]|\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)|\u001b[@-Z\\-_]/g

/**
 * `text` as a terminal would leave it: no color or cursor escapes, and of a line redrawn with `\r`
 * (a progress bar) its last state only.
 */
export const cleanOutput = (text: string): string =>
  text
    .replace(ESCAPES, "")
    .replaceAll("\r\n", "\n")
    .split("\n")
    .map((line) => {
      if (!line.includes("\r")) return line
      return line.split("\r").findLast((state) => state !== "") ?? ""
    })
    .join("\n")

/** What stands for the middle of an output that was too long. */
export const OUTPUT_CUT = "\n[…]\n"

/**
 * What a stream of a command printed, as Daive keeps it: its start, then its end, `limit`
 * characters at most in all; `cut` once something in between went.
 */
export interface Printed {
  readonly head: string
  readonly tail: string
  readonly cut: boolean
}

export const NOTHING_PRINTED: Printed = { head: "", tail: "", cut: false }

/** `printed` once `chunk` came: a third of `limit` for the start, the rest for the end. */
export const printedAfter = (printed: Printed, chunk: string, limit: number): Printed => {
  const headMax = Math.floor(limit / 3)
  const tailMax = limit - headMax
  const filling = !printed.cut && printed.tail === ""
  const head = filling ? printed.head + chunk : printed.head
  const tail =
    filling && head.length <= headMax ? "" : filling ? head.slice(headMax) : printed.tail + chunk
  if (tail.length <= tailMax) return { head: head.slice(0, headMax), tail, cut: printed.cut }
  return { head: head.slice(0, headMax), tail: tail.slice(tail.length - tailMax), cut: true }
}

/** What `printed` reads as: cleaned, the cut marked. */
export const printedText = (printed: Printed): string =>
  cleanOutput(
    printed.cut ? `${printed.head}${OUTPUT_CUT}${printed.tail}` : printed.head + printed.tail,
  )
