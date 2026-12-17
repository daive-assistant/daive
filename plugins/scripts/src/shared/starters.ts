import type { Text } from "@daive/sdk/contracts"
import { ScriptMessages } from "../messages.ts"

/** A starter a new script begins from: code, not copy, so its comments are English. */
export interface ScriptStarter {
  readonly id: string
  readonly title: Text
  readonly description: Text
  readonly code: string
}

const BLANK = `// What this script does, in one sentence.
import { $, log } from "daive:core"

export default async function (input: Input) {
  // It runs in the folder of the workspace (or of the worktree): cwd of daive:core.
  const branch = await $\`git rev-parse --abbrev-ref HEAD\`
  log("Working on", branch)

  // What it returns ends its run: its declared outputs are read from it.
  return { branch }
}
`

const LAUNCH = `// Launches an action on my target, waits for its run and tells me how it ended.
import { actions, notify, runs, target } from "daive:core"

export default async function (input: Input) {
  if (target === null) throw new Error("Launch this script on a target.")
  // An action of the catalog, by its kind and its name: daive:actions lists them, typed.
  const run = await actions.launch({ kind: "agent", name: "review" }, { targets: [target] })
  const ended = await runs.wait(run.id, { timeout: 1800 })
  await notify({ title: \`Review \${ended.status}\`, href: ended.href })
  return { status: ended.status }
}
`

/** The starters, the blank one first. */
export const SCRIPT_STARTERS: ReadonlyArray<ScriptStarter> = [
  {
    id: "blank",
    title: ScriptMessages.text("starter.blank"),
    description: ScriptMessages.text("starter.blankDescription"),
    code: BLANK,
  },
  {
    id: "launch",
    title: ScriptMessages.text("starter.launch"),
    description: ScriptMessages.text("starter.launchDescription"),
    code: LAUNCH,
  },
]

/** The code of the starter `id`; the blank one for an id no starter has. */
export const starterOf = (id = "blank"): string =>
  (SCRIPT_STARTERS.find((one) => one.id === id) ?? SCRIPT_STARTERS[0])?.code ?? BLANK

/** Whether `code` is still a starter as written (or empty): replacing it loses nothing. */
export const isStarter = (code: string): boolean =>
  code.trim() === "" || SCRIPT_STARTERS.some((starter) => starter.code === code)
