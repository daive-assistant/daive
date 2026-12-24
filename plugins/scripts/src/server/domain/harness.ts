import type { PageReading } from "@daive/sdk/contracts"
import { CORE_SCRIPT_MODULE, SCRIPT_MODULE_PREFIX } from "../../shared/script.ts"

/**
 * How a script runs: Node starts on the harness `daive-program.mjs`, written to a temporary folder
 * of the execution's own, with `--import` on the loader's hooks (`modules.ts`). The harness reads
 * the execution's context (`$DAIVE_CONTEXT`) and input (`$DAIVE_INPUT`), imports `daive:core` for
 * the `daive` argument, imports the script where it is (its relative imports within its folder and
 * the project's packages work; the loader refuses a file of the folder not as approved, and a file
 * outside it that is not a package), calls its default export once with `(input, daive)`, writes
 * `{ ok, value }` or `{ ok: false, error }` to the context's `answer` file, flushes its output and
 * exits (code 1 when it threw): what the script left running (a timer, a socket) does not hold the
 * run. What it throws is its answer, not a crash; an `Error`'s stack goes to its stderr, for its
 * author.
 */

/** What Node starts on. */
export const HARNESS_FILE = "daive-program.mjs"

/** The execution's context, as JSON (`ProgramContext`): its path is `$DAIVE_CONTEXT`. */
export const CONTEXT_FILE = "context.json"

/** The script's inputs, as JSON: its path is `$DAIVE_INPUT`. */
export const INPUT_FILE = "input.json"

/** Where the harness writes its answer. */
export const ANSWER_FILE = "result.json"

/** The socket of the execution's calls to Daive: its path is `$DAIVE_TOOLS`. */
export const SOCKET_FILE = "calls.sock"

/** The `HOME` of an isolated script, in the execution's folder. */
export const ISOLATED_HOME = "home"

/**
 * What the harness reads of the execution's context; `daive:core` reads `cwd`, `target`,
 * `dryRun` and `pageRun`.
 */
export interface ProgramContext {
  /** The script's module, as a `file:` URL. */
  readonly program: string
  /** Where the harness writes its answer. */
  readonly answer: string
  /** Where the script works: its commands run there. */
  readonly cwd: string
  readonly target: { readonly kind: string; readonly id: string; readonly label: string } | null
  /** The run is a dry run (`Grant.shadow`): what the script writes through Daive is held. */
  readonly dryRun: boolean
  /** The run gives a page its data (`LaunchRequest.reading`): why; `null` for any other. */
  readonly pageRun: PageReading | null
}

/** The specifier of the runtime's own module. */
const CORE_SPECIFIER = `${SCRIPT_MODULE_PREFIX}${CORE_SCRIPT_MODULE}`

/** The harness: plain JavaScript, Node's own modules only (and `daive:core`). */
export const HARNESS_SOURCE = `// Written by Daive for one execution of a script: runs its default export once.
import { readFileSync, writeFileSync } from "node:fs"

const context = JSON.parse(readFileSync(process.env.DAIVE_CONTEXT, "utf8"))
const input = JSON.parse(readFileSync(process.env.DAIVE_INPUT, "utf8"))

const messageOf = (error) =>
  error instanceof Error ? error.message : typeof error === "string" ? error : String(error)

const answer = (value) => writeFileSync(context.answer, JSON.stringify(value))
const flushed = (stream) => new Promise((resolve) => stream.write("", () => resolve()))

let code = 0
try {
  const { daive } = await import(${JSON.stringify(CORE_SPECIFIER)})
  const program = await import(context.program)
  if (typeof program.default !== "function") {
    throw new Error("The script has no default export: export default async (input, daive) => result.")
  }
  const value = await program.default(input, daive)
  let text
  try {
    text = JSON.stringify(value === undefined ? { ok: true } : { ok: true, value })
  } catch (error) {
    throw new Error("What the script returns cannot be written as JSON: " + messageOf(error))
  }
  if (text === undefined) throw new Error("What the script returns cannot be written as JSON.")
  writeFileSync(context.answer, text)
} catch (error) {
  if (error instanceof Error && error.stack) console.error(error.stack)
  answer({ ok: false, error: messageOf(error) })
  code = 1
}
await Promise.all([flushed(process.stdout), flushed(process.stderr)])
process.exit(code)
`

/** What the harness wrote to its answer file. */
export type HarnessAnswer =
  /** The default export returned; `none` when it returned nothing. */
  | { readonly _tag: "Answered"; readonly value: unknown; readonly none: boolean }
  | { readonly _tag: "Threw"; readonly message: string }
  /** Empty: the harness did not get as far (the process died, or exited first). */
  | { readonly _tag: "None" }
  /** Not what the harness writes. */
  | { readonly _tag: "Unreadable" }

/** Reads the harness's answer file. Pure. */
export const harnessAnswerOf = (text: string): HarnessAnswer => {
  if (text.trim() === "") return { _tag: "None" }
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return { _tag: "Unreadable" }
  }
  if (typeof parsed !== "object" || parsed === null) return { _tag: "Unreadable" }
  const found = parsed as { ok?: unknown; value?: unknown; error?: unknown }
  if (found.ok === true) {
    const none = !("value" in found)
    return { _tag: "Answered", value: none ? null : (found.value ?? null), none }
  }
  if (found.ok === false && typeof found.error === "string") {
    return { _tag: "Threw", message: found.error }
  }
  return { _tag: "Unreadable" }
}

/** Where a run of a script happens, for its `DAIVE_*` variables. */
export interface ScriptPlace {
  readonly runId: string
  /** The workspace's main folder; `null`: it works in no workspace. */
  readonly workspaceDir: string | null
  /**
   * The checkout the run is placed in (its cwd): a worktree, or the main folder; in no workspace,
   * the empty folder of the run.
   */
  readonly checkoutDir: string
}

/** The files of one execution, in its temporary folder. */
export interface ExecutionFiles {
  readonly input: string
  readonly answer: string
  readonly tools: string
  readonly context: string
}

/**
 * What a script gets on top of `ChildEnv.forScript`'s allow-list, which nothing overrides:
 * `TERM=dumb` and the `DAIVE_*` variables. No input, no setting and no secret: a script reads its
 * inputs from its first argument, and reaches a plugin's service through its functions.
 */
export const scriptEnvOf = (
  place: ScriptPlace,
  files: Pick<ExecutionFiles, "input" | "tools" | "context">,
): Readonly<Record<string, string>> => ({
  TERM: "dumb",
  DAIVE_RUN_ID: place.runId,
  ...(place.workspaceDir === null ? {} : { DAIVE_WORKSPACE_DIR: place.workspaceDir }),
  DAIVE_CHECKOUT_DIR: place.checkoutDir,
  DAIVE_INPUT: files.input,
  DAIVE_TOOLS: files.tools,
  DAIVE_CONTEXT: files.context,
})

/**
 * The environment of an isolated script (`isolated: true`): a `HOME` of its own, no SSH agent and
 * none of the person's `XDG_*` folders. Not a sandbox: it still has my rights on my files.
 */
export const isolatedScriptEnvOf = <V>(
  env: Readonly<Record<string, V>>,
  home: V,
): Readonly<Record<string, V>> => ({
  ...Object.fromEntries(
    Object.entries(env).filter(([name]) => name !== "SSH_AUTH_SOCK" && !name.startsWith("XDG_")),
  ),
  HOME: home,
})

/** Every string of `value`, keys included, once each. */
export const stringsIn = (value: unknown): ReadonlyArray<string> => {
  const found = new Set<string>()
  const visit = (item: unknown): void => {
    if (typeof item === "string") found.add(item)
    else if (Array.isArray(item)) item.forEach(visit)
    else if (typeof item === "object" && item !== null) {
      for (const [key, inner] of Object.entries(item)) {
        found.add(key)
        visit(inner)
      }
    }
  }
  visit(value)
  return [...found]
}

/** `value` with `f` applied to every string in it, keys included. */
export const mapStrings = (value: unknown, f: (text: string) => string): unknown => {
  if (typeof value === "string") return f(value)
  if (Array.isArray(value)) return value.map((item) => mapStrings(item, f))
  if (typeof value === "object" && value !== null) {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [f(key), mapStrings(item, f)]),
    )
  }
  return value
}
