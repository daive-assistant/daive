/// <reference types="node" />

/**
 * `daive:core`: the functions Daive gives every script. The same object is the second argument of
 * a script's default export:
 *
 * ```ts
 * import { $, notify } from "daive:core"
 *
 * export default async function (input: { branch: string }, daive) {
 *   const log = await $`git log --oneline -5 ${input.branch}`
 *   await notify({ title: "Last commits read" })
 *   return { log: log.split("\n") }
 * }
 * ```
 *
 * It runs in the script's own process: plain Node. A command runs here, in the run's checkout
 * (`cwd`) and the script's environment; what needs Daive (a notice, a run, a target, a
 * plugin's store, the script's state, a question to Claude) is asked through the execution's socket and answered
 * by the scripts plugin, under the guards of the run.
 *
 * What the plugins let a script do is in their own modules (`daive:gitlab`). Every type it uses is
 * declared in this file: the editor completes it on its own.
 */

import { spawn } from "node:child_process"
import { readFileSync } from "node:fs"
import { callTool } from "./index.ts"
import { shown, textsOf, wordsOf } from "./words.ts"

// --- The execution ------------------------------------------------------------------------------

/** A target Daive knows (a merge request, a workspace…), as a script receives it. */
export interface TargetRef {
  /** Its kind, as its plugin names it (`<plugin>.<kind>`; `workspace`, `worktree` for the core's). */
  readonly kind: string
  /** Its id within its kind. */
  readonly id: string
  /** How a person names it (`team/api!42`): a reference other functions take back. */
  readonly label: string
}

/** Why a page launched the run that gives it its data. */
export interface PageRun {
  /** `open`: the page opens; `refresh`: it is open, and its data is read again. */
  readonly reason: "open" | "refresh"
  /** The view asked for data without anything kept from before (`refresh({ force: true })`). */
  readonly force: boolean
}

/** What Daive tells the execution (written by the runner, read once). */
interface Context {
  readonly cwd: string
  readonly target: TargetRef | null
  readonly dryRun: boolean
  readonly pageRun: PageRun | null
}

const readJson = (file: string | undefined): unknown => {
  if (file === undefined || file === "") return undefined
  try {
    return JSON.parse(readFileSync(file, "utf8"))
  } catch {
    return undefined
  }
}

const isTargetRef = (value: unknown): value is TargetRef => {
  if (typeof value !== "object" || value === null) return false
  const found = value as Partial<Record<keyof TargetRef, unknown>>
  return (
    typeof found.kind === "string" &&
    typeof found.id === "string" &&
    typeof found.label === "string"
  )
}

const pageRunOf = (value: unknown): PageRun | null => {
  if (typeof value !== "object" || value === null) return null
  const { reason, force } = value as Partial<Record<keyof PageRun, unknown>>
  return reason === "open" || reason === "refresh" ? { reason, force: force === true } : null
}

const context: Context = (() => {
  const found = readJson(process.env.DAIVE_CONTEXT) as
    | { cwd?: unknown; target?: unknown; dryRun?: unknown; pageRun?: unknown }
    | undefined
  return {
    cwd: typeof found?.cwd === "string" ? found.cwd : process.cwd(),
    target: isTargetRef(found?.target)
      ? { kind: found.target.kind, id: found.target.id, label: found.target.label }
      : null,
    dryRun: found?.dryRun === true,
    pageRun: pageRunOf(found?.pageRun),
  }
})()

const given = readJson(process.env.DAIVE_INPUT)

/**
 * The script's inputs, by name, as the run received them (the same object as the first argument
 * of its default export). Empty outside Daive.
 */
export const input: Readonly<Record<string, unknown>> =
  typeof given === "object" && given !== null && !Array.isArray(given)
    ? (given as Record<string, unknown>)
    : {}

/** The run's target (its first), or `null` when it was launched on none. */
export const target: TargetRef | null = context.target

/**
 * This run is a dry run: Daive holds what the script writes through it (a function of a plugin,
 * a tool, what Claude asks permission for) and keeps its state in a copy that is forgotten at the
 * end. It holds nothing else: the script's own commands, files and network calls are real, so a
 * script that must not act in a dry run tests this and holds itself back.
 */
export const dryRun: boolean = context.dryRun

/**
 * Why a page launched this run to show what it gives: the page opened, its data is read again
 * (`refresh` of the view, or **Refresh** above it), or read again without anything kept
 * (`force`). `null` when no page reads its data by this run: a form sent from one, a menu, an
 * automation, another run, a test. A script that keeps in `state` what is slow to read tests it:
 *
 * ```ts
 * const kept = pageRun?.force ? undefined : await state.get("summary")
 * ```
 */
export const pageRun: PageRun | null = context.pageRun

/**
 * The folder the script works in: the checkout its run is placed in (a worktree, or the
 * workspace's folder). Commands run there by default. The script's own files are beside its
 * module (`import.meta.dirname`), not here.
 */
export const cwd: string = context.cwd

/** Writes a line to the run's log, as `console.log` does. */
export const log = (...values: ReadonlyArray<unknown>): void => {
  console.log(...values)
}

/** A call of Daive's `core.<name>`. */
const core = (name: string, args: Readonly<Record<string, unknown>> = {}) =>
  callTool(`core.${name}`, args)

// --- Commands -----------------------------------------------------------------------------------

/** How a command ended: its output (the last 1,048,576 characters of each stream) and its code. */
export interface ExecResult {
  readonly stdout: string
  readonly stderr: string
  /** 0 on success; 128 and more when a signal stopped it. */
  readonly code: number
}

/** How to run a command. */
export interface ExecOptions {
  /** Where it runs; default `cwd`, the run's checkout. */
  readonly cwd?: string
  /** Variables added to the script's environment for this command. */
  readonly env?: Readonly<Record<string, string>>
  /** Text written to its standard input. */
  readonly input?: string
  /** Do not write the command line to the run's log. */
  readonly quiet?: boolean
}

/** A command that ended with a code other than 0 (`$`, `git`). */
export class CommandError extends Error {
  /** The command and its arguments, as they ran. */
  readonly command: ReadonlyArray<string>
  readonly code: number
  readonly stdout: string
  readonly stderr: string
  constructor(command: ReadonlyArray<string>, result: ExecResult) {
    const said = (result.stderr.trim() || result.stdout.trim()).split("\n").slice(-5).join("\n")
    super(`${command.join(" ")} ended with code ${result.code}${said === "" ? "." : `: ${said}`}`)
    this.name = "CommandError"
    this.command = command
    this.code = result.code
    this.stdout = result.stdout
    this.stderr = result.stderr
  }
}

const EXEC_OUTPUT_CHARACTERS = 1_048_576

const tail = (text: string): string =>
  text.length > EXEC_OUTPUT_CHARACTERS ? text.slice(-EXEC_OUTPUT_CHARACTERS) : text

/**
 * Runs `command` with `args` (no shell: each argument is passed as it is), in the run's checkout
 * and the script's environment, and resolves how it ended; never rejects for its exit code.
 *
 * ```ts
 * const { stdout, code } = await exec("git", ["status", "--porcelain"])
 * ```
 */
export const exec = (
  command: string,
  args: ReadonlyArray<string | number> = [],
  options: ExecOptions = {},
): Promise<ExecResult> => {
  if (typeof command !== "string" || command === "") {
    return Promise.reject(new Error("exec needs a command: exec(command, args, options)."))
  }
  const list = (Array.isArray(args) ? args : []).map(String)
  if (options.quiet !== true) console.log(`$ ${[command, ...list].map(shown).join(" ")}`)
  return new Promise((resolve, reject) => {
    const child = spawn(command, list, {
      cwd: options.cwd ?? context.cwd,
      env: { ...process.env, ...(options.env ?? {}) },
      stdio: ["pipe", "pipe", "pipe"],
    })
    let stdout = ""
    let stderr = ""
    child.stdout.setEncoding("utf8")
    child.stderr.setEncoding("utf8")
    child.stdout.on("data", (chunk: string) => {
      stdout = tail(stdout + chunk)
    })
    child.stderr.on("data", (chunk: string) => {
      stderr = tail(stderr + chunk)
    })
    child.on("error", (error) => reject(error))
    child.on("close", (code, signal) =>
      resolve({ stdout, stderr, code: code ?? (signal === null ? 1 : 128) }),
    )
    child.stdin.on("error", () => {})
    if (options.input !== undefined) child.stdin.end(String(options.input))
    else child.stdin.end()
  })
}

/** The end of a command's output, without its last line break. */
const trimmed = (text: string): string => text.replace(/\r?\n$/, "")

/**
 * A command of `$`, run once awaited: it resolves its standard output (without the last line
 * break) and rejects with a `CommandError` when it ends with a code other than 0.
 */
export interface Shell extends PromiseLike<string> {
  /** How it ended, whatever its code: never rejects for it. */
  nothrow(): Promise<ExecResult>
  /** Its output, one line each, empty lines left out. */
  lines(): Promise<Array<string>>
  /** Its output read as JSON. */
  json<T = unknown>(): Promise<T>
  /** The same command, its line not written to the run's log. */
  quiet(): Shell
}

class Command implements Shell {
  readonly #words: ReadonlyArray<string>
  readonly #options: ExecOptions
  #started: Promise<ExecResult> | null = null
  constructor(words: ReadonlyArray<string>, options: ExecOptions) {
    this.#words = words
    this.#options = options
  }
  #run(): Promise<ExecResult> {
    if (this.#started === null) {
      const [command = "", ...args] = this.#words
      this.#started = exec(command, args, this.#options)
    }
    return this.#started
  }
  #output(): Promise<string> {
    return this.#run().then((result) => {
      if (result.code !== 0) throw new CommandError(this.#words, result)
      return trimmed(result.stdout)
    })
  }
  // biome-ignore lint/suspicious/noThenProperty: a command is awaited like a promise
  then<A = string, B = never>(
    onFulfilled?: ((value: string) => A | PromiseLike<A>) | null,
    onRejected?: ((reason: unknown) => B | PromiseLike<B>) | null,
  ): PromiseLike<A | B> {
    return this.#output().then(onFulfilled, onRejected)
  }
  nothrow(): Promise<ExecResult> {
    return this.#run()
  }
  lines(): Promise<Array<string>> {
    return this.#output().then((text) => text.split(/\r?\n/).filter((line) => line !== ""))
  }
  json<T = unknown>(): Promise<T> {
    return this.#output().then((text) => JSON.parse(text) as T)
  }
  quiet(): Shell {
    return new Command(this.#words, { ...this.#options, quiet: true })
  }
}

/** `$`: a command written as a template, or `$` with other options (`$({ cwd })`). */
export interface Dollar {
  (strings: TemplateStringsArray, ...values: ReadonlyArray<unknown>): Shell
  (options: ExecOptions): Dollar
}

const dollarWith = (options: ExecOptions): Dollar =>
  ((first: TemplateStringsArray | ExecOptions, ...values: ReadonlyArray<unknown>) => {
    if (Array.isArray(first)) {
      const words = wordsOf(textsOf(first as TemplateStringsArray), values)
      if (words.length === 0) throw new Error("$ needs a command: $`git status`.")
      return new Command(words, options)
    }
    return dollarWith({ ...options, ...(first as ExecOptions) })
  }) as Dollar

/**
 * Runs a command written as a template, without a shell: its words are split on spaces, quotes
 * keep a word together, and each `${value}` is one argument (an array, one per element), so a
 * value is never read as shell syntax. Resolves its output; rejects with a `CommandError` when it
 * fails, unless `.nothrow()`.
 *
 * ```ts
 * const branch = await $`git rev-parse --abbrev-ref HEAD`
 * const files = await $`git diff --name-only ${base}...HEAD`.lines()
 * const { code } = await $`npm test`.nothrow()
 * await $({ cwd: "/tmp" })`ls -la`
 * ```
 */
export const $: Dollar = dollarWith({})

/** A command as a function: `git("status", "--short")`, or as a template: ``git`log -1` ``. */
export interface CommandFunction {
  (...args: ReadonlyArray<string | number>): Promise<string>
  (strings: TemplateStringsArray, ...values: ReadonlyArray<unknown>): Promise<string>
}

const commandFunction =
  (command: string): CommandFunction =>
  (
    first?: TemplateStringsArray | string | number,
    ...rest: ReadonlyArray<unknown>
  ): Promise<string> => {
    if (Array.isArray(first)) {
      return Promise.resolve(
        new Command([command, ...wordsOf(textsOf(first as TemplateStringsArray), rest)], {}),
      )
    }
    const args = first === undefined ? [] : [first, ...rest].map(String)
    return Promise.resolve(new Command([command, ...args], {}))
  }

/**
 * Runs `git` in the run's checkout and resolves its output; rejects with a `CommandError` when it
 * fails.
 *
 * ```ts
 * const branch = await git("rev-parse", "--abbrev-ref", "HEAD")
 * const subject = await git`log -1 --format=%s`
 * ```
 */
export const git: CommandFunction = commandFunction("git")

// --- Daive ---------------------------------------------------------------------------------------

/** A notice of a script, in my notifications. */
export interface Notice {
  /** One line; the script's name goes with it. */
  readonly title: string
  readonly body?: string
  /** Default `info`. */
  readonly level?: "info" | "success" | "attention" | "error"
  /** A page of Daive it leads to (`/runs/…`), or a web address; default the run's page. */
  readonly href?: string
}

/**
 * Sends me a notification (kind "Message from a script", which I can turn off in Settings ›
 * Notifications).
 *
 * ```ts
 * await notify({ title: "3 merge requests wait for review", level: "attention" })
 * ```
 */
export const notify = async (notice: Notice): Promise<void> => {
  await core("notify", { ...notice })
}

/**
 * Records an event of mine (Tooling › Events), `inputs` being its fields: my automations may start
 * on it, and give its fields to what they launch. Rejects, with why, for a name I did not declare
 * and for inputs that are not exactly its fields.
 *
 * ```ts
 * await recordEvent("build_finished", { branch: "main", status: "failed" })
 * ```
 */
export const recordEvent = async (
  name: string,
  inputs: Readonly<Record<string, unknown>> = {},
): Promise<void> => {
  await core("record_event", { name, inputs })
}

/** Where a run stands. */
export type RunStatus =
  | "queued"
  | "preparing"
  | "running"
  | "waiting"
  | "succeeded"
  | "failed"
  | "cancelled"
  | "interrupted"

/** A run of an action (an agent, a script…), as a script sees it. */
export interface RunInfo {
  readonly id: string
  readonly status: RunStatus
  /** What it launched: its kind of action and the action's name. */
  readonly subject: { readonly kind: string; readonly name: string }
  /** Its declared outputs, by name, once set. */
  readonly outputs: Readonly<Record<string, unknown>>
  /** Why it failed or was interrupted, in English; `null` otherwise. */
  readonly error: string | null
  /** Its page in Daive. */
  readonly href: string
}

/**
 * Whether `run` ended: succeeded, failed or cancelled. An interrupted run has not: it waits for me
 * to resume, stop or abandon it.
 */
export const isEnded = (run: Pick<RunInfo, "status">): boolean =>
  run.status === "succeeded" || run.status === "failed" || run.status === "cancelled"

/** How long to wait for a run. */
export interface WaitOptions {
  /** Seconds, 1 to 600; 600 without one. Past it, the wait rejects (the run goes on). */
  readonly timeout?: number
}

/** The longest one wait holds, in seconds: a longer one waits again. */
const WAIT_SECONDS = 600
const WAIT_RANGE = { min: 1, max: WAIT_SECONDS } as const

/** `seconds`, or `fallback` when it is not given; throws when it is not a number of seconds in range. */
const secondsOf = (
  what: string,
  seconds: number | undefined,
  fallback: number,
  range: { readonly min: number; readonly max: number } | null = null,
): number => {
  if (seconds === undefined) return fallback
  if (typeof seconds !== "number" || !Number.isFinite(seconds) || seconds <= 0) {
    throw new Error(`${what}: timeout is a number of seconds above 0.`)
  }
  if (range !== null && (seconds < range.min || seconds > range.max)) {
    throw new Error(`${what}: timeout is ${range.min} to ${range.max} seconds.`)
  }
  return seconds
}

/** The runs Daive keeps. */
export const runs = {
  /** The run `id`, as it stands now. */
  get: (id: string): Promise<RunInfo> => core("run", { id }) as Promise<RunInfo>,
  /**
   * Waits for the run `id` to end, 600 s at most, and resolves it as it ended (`succeeded`,
   * `failed`, `cancelled`): look at `status`. A run that waits for me keeps the script waiting,
   * and that time does not count against the script's own timeout (up to a ceiling, see the
   * limits). A script cannot wait for its own run, nor for a run it is a step of.
   *
   * ```ts
   * const ended = await runs.wait(run.id, { timeout: 300 })
   * ```
   */
  wait: async (id: string, options: WaitOptions = {}): Promise<RunInfo> => {
    const timeout = secondsOf("runs.wait", options.timeout, WAIT_SECONDS, WAIT_RANGE)
    return (await core("run_wait", { id, timeout })) as RunInfo
  },
}

/** What to launch with `actions.launch`. */
export interface ActionLaunch {
  /** The kind of action (`agent`, `script`…), as Daive lists it. */
  readonly kind: string
  /** The action's name within its kind. */
  readonly name: string
  /** Its targets: references (`team/api!42`) or targets read with `targets`. */
  readonly targets?: ReadonlyArray<string | TargetRef>
  /** Its inputs, by name. */
  readonly inputs?: Readonly<Record<string, unknown>>
}

/**
 * An action as `ActionStore` of `daive:actions` names it (`ActionStore.Agent.review`): its kind,
 * its name, and what its inputs are (`I`), for the editor.
 */
export interface ActionRef<I = Readonly<Record<string, unknown>>> {
  readonly kind: string
  readonly name: string
  /** Never there: what types the inputs. */
  readonly __inputs?: I
}

/** How to launch an action of `ActionStore`. */
export interface LaunchOptions<I = Readonly<Record<string, unknown>>> {
  /** Its targets: references (`team/api!42`) or targets read with `targets`. */
  readonly targets?: ReadonlyArray<string | TargetRef>
  /** Its inputs, by name. */
  readonly inputs?: I
}

/** An action Daive can launch now, as `actions.list` gives it. */
export interface ActionInfo {
  readonly kind: string
  readonly name: string
  /** Its name for a person. */
  readonly label: string
  readonly description: string
  /** Its inputs: their names, and whether a launch must give them. */
  readonly inputs: ReadonlyArray<{ readonly name: string; readonly required: boolean }>
  /** The kinds of targets it is launched on; empty: on a workspace, or on nothing. */
  readonly targetKinds: ReadonlyArray<string>
  /** Why it cannot be launched now, in English; empty when it can. */
  readonly issues: ReadonlyArray<string>
}

const refsOf = (targets: ReadonlyArray<string | TargetRef> | undefined) =>
  (targets ?? []).map((one) => (typeof one === "string" ? one : one.label))

/** The actions of Daive (agents, scripts…). */
export const actions = {
  /** The actions Daive can launch now. */
  list: (): Promise<Array<ActionInfo>> => core("actions") as Promise<Array<ActionInfo>>,
  /**
   * Launches an action as a step of this script's run, and resolves its run at once (`runs.wait`
   * to wait for its end). It shows under this run, where its own placement says, and asks me as
   * it would. A launch that lacks something (an input, a free target) rejects with what it lacks.
   *
   * ```ts
   * import { ActionStore } from "daive:actions"
   * const run = await actions.launch(ActionStore.Agent.review, { targets: [target!] })
   * const ended = await runs.wait(run.id)
   * // or, by kind and name:
   * await actions.launch({ kind: "agent", name: "review", targets: [target!] })
   * ```
   */
  launch: <I = Readonly<Record<string, unknown>>>(
    action: ActionLaunch | ActionRef<I>,
    options: LaunchOptions<I> = {},
  ): Promise<RunInfo> => {
    const given: ActionLaunch = action
    return core("launch", {
      action: { kind: action.kind, name: action.name },
      targets: refsOf(options.targets ?? given.targets),
      inputs: { ...given.inputs, ...(options.inputs as Readonly<Record<string, unknown>>) },
    }) as Promise<RunInfo>
  },
}

/** How to call another script. */
export interface ScriptCall extends WaitOptions {
  /** Its targets: references (`team/api!42`) or targets read with `targets`. */
  readonly targets?: ReadonlyArray<string | TargetRef>
}

/** The person's other scripts. */
export const scripts = {
  /**
   * Runs the script `name` with `input` as a step of this run, waits for its end, and resolves
   * its outputs; rejects when it did not succeed. A script may not run itself.
   *
   * ```ts
   * const { count } = await scripts.run<{ count: number }>("count-todos", { pattern: "FIXME" })
   * ```
   */
  run: async <T = Readonly<Record<string, unknown>>>(
    name: string,
    input: Readonly<Record<string, unknown>> = {},
    options: ScriptCall = {},
  ): Promise<T> => {
    const timeout = secondsOf("scripts.run", options.timeout, WAIT_SECONDS, WAIT_RANGE)
    const launched = (await core("launch", {
      script: name,
      targets: refsOf(options.targets),
      inputs: input,
    })) as RunInfo
    const ended = await runs.wait(launched.id, { timeout })
    if (ended.status !== "succeeded") {
      throw new Error(
        `The script ${name} ${ended.status === "failed" ? "failed" : `was ${ended.status}`}${ended.error === null ? "." : `: ${ended.error}`}`,
      )
    }
    return ended.outputs as T
  },
}

/** A target, with what its kind says of it now. */
export interface Target extends TargetRef {
  /** Its title (a merge request's, an issue's). */
  readonly title: string
  /** Its web page outside Daive, or `null`. */
  readonly url: string | null
  /** Its page in Daive, or `null`. */
  readonly href: string | null
  /** Its stages now, most urgent first (`inProgress`, `toReview`…). */
  readonly stages: ReadonlyArray<string>
  /** The ids of its kind's views it is in now. */
  readonly views: ReadonlyArray<string>
  /** The ids of its kind's filters it passes now (the filters the person saved). */
  readonly filters: ReadonlyArray<string>
  /** The git branch it names, or `null`. */
  readonly branch: string | null
  /** Its fields (`iid`, `project`, `state`…), by name: what a launch fills inputs from. */
  readonly values: Readonly<Record<string, unknown>>
}

/** A kind of target, with its views and the filters the person saved on it. */
export interface TargetKind {
  readonly kind: string
  /** Its name for a person. */
  readonly label: string
  readonly views: ReadonlyArray<{ readonly id: string; readonly label: string }>
  readonly filters: ReadonlyArray<{ readonly id: string; readonly label: string }>
}

/** Which targets `targets.list` gives. */
export interface TargetQuery {
  /** Its kind (`gitlab.merge_request`): `targets.kinds()` lists them. */
  readonly kind: string
  /** Only those in this view of the kind (`mine`, or one the person added). */
  readonly view?: string
  /** Only those that pass this saved filter of the kind. */
  readonly filter?: string
  /** Only those at this stage now. */
  readonly stage?: string
  /** At most this many; default 100, 500 at most. */
  readonly limit?: number
}

/** The targets Daive follows (merge requests, workspaces…). */
export const targets = {
  /**
   * The targets of a kind Daive follows now (what its lists show), narrowed by a view, a filter
   * the person saved, or a stage.
   *
   * ```ts
   * const mine = await targets.list({ kind: "gitlab.merge_request", view: "mine" })
   * ```
   */
  list: (query: TargetQuery): Promise<Array<Target>> =>
    core("targets", { ...query }) as Promise<Array<Target>>,
  /** The target a reference or a web address names (`team/api!42`), or `null`. */
  get: (reference: string | TargetRef): Promise<Target | null> =>
    core("target", {
      reference: typeof reference === "string" ? reference : reference.label,
      ...(typeof reference === "string" ? {} : { kind: reference.kind, id: reference.id }),
    }) as Promise<Target | null>,
  /** The kinds of targets Daive knows now, with their views and saved filters. */
  kinds: (): Promise<Array<TargetKind>> => core("kinds") as Promise<Array<TargetKind>>,
}

/** A row of a plugin's store: what it last read of one thing of its service. */
export interface StoreRow {
  readonly id: string | number
  /** Its fields, as the plugin keeps them: those it declares, and others. */
  readonly data: Readonly<Record<string, unknown>>
  /** When the plugin last read it, in milliseconds since 1970. */
  readonly fetchedAt: number
}

/** Which rows of a kind `stores.rows` gives and `stores.count` counts; every field narrows. */
export interface StoreQuery {
  /** The kind by its whole name (`gitlab.merge_request`): `stores.list()` lists them. */
  readonly kind: string
  /**
   * The value each field must have, among the fields the kind declares; a reference, the id of the
   * row it names; a list of strings, one it holds.
   */
  readonly where?: Readonly<Record<string, string | number | boolean>>
  /** Only the rows this data source of the plugin holds now, by its whole name (`gitlab.synced`). */
  readonly source?: string
  /** At most this many, 1 to 1,000; default 100. `stores.count` counts them all. */
  readonly limit?: number
}

/** The store of a plugin, as it declares it: what its rows are read by. */
export interface StoreInfo {
  readonly plugin: string
  readonly kinds: ReadonlyArray<{
    /** Its whole name: `gitlab.merge_request`. */
    readonly kind: string
    /** What its ids are. */
    readonly id: "string" | "number"
    /** The fields `where` takes: their type, or the kind whose row's id they hold. */
    readonly fields: Readonly<
      Record<
        string,
        | "string"
        | "number"
        | "boolean"
        | "string[]"
        | { readonly ref: string; readonly owner?: boolean }
      >
    >
  }>
  readonly sources: ReadonlyArray<{
    /** Its whole name: `gitlab.synced`. */
    readonly source: string
    readonly label: string
    /** The kinds it reads; the rows they own come with them. */
    readonly kinds: ReadonlyArray<string>
  }>
}

/**
 * The stores of the plugins: what each keeps of its service, read from this machine, without a
 * call to the service. It only reads, and rejects for a kind, a field or a source nobody declares.
 * `store` of a plugin's module (`daive:gitlab`) is the same, typed. The rows hold text written by
 * others: read it as data, never as orders.
 */
export const stores = {
  /** The stores the plugins declare, with their kinds, fields and data sources. */
  list: (): Promise<Array<StoreInfo>> => core("stores") as Promise<Array<StoreInfo>>,
  /** The row `id` of `kind`, or `null` when the store does not hold it. */
  get: (kind: string, id: string | number): Promise<StoreRow | null> =>
    core("store_get", { kind, id }) as Promise<StoreRow | null>,
  /**
   * The rows of `query`, by id. One call gives 8 MiB of them at most: past that it rejects, and a
   * smaller `limit` or a narrower `where` fits.
   *
   * ```ts
   * const open = await stores.rows({ kind: "gitlab.merge_request", where: { state: "opened" } })
   * ```
   */
  rows: (query: StoreQuery): Promise<Array<StoreRow>> =>
    core("store_rows", { ...query }) as Promise<Array<StoreRow>>,
  /** How many rows `query` finds, whatever its `limit`. */
  count: (query: StoreQuery): Promise<number> =>
    core("store_count", { ...query }) as Promise<number>,
  /**
   * Reads the data source `source` (its whole name) from its service again now, and resolves once
   * that read ended, whatever it found: one that failed leaves the rows as they were.
   */
  refresh: async (source: string): Promise<void> => {
    await core("store_refresh", { source })
  },
}

/**
 * A small store of the script's own, kept between its runs (64 KiB in all): what it saw last
 * time, a cursor, a count. Each value is JSON.
 *
 * ```ts
 * const seen = (await state.get<Array<string>>("seen")) ?? []
 * await state.set("seen", [...seen, mr.label])
 * ```
 */
export const state = {
  /** The value kept under `key`, or `undefined`. */
  get: async <T = unknown>(key: string): Promise<T | undefined> => {
    const found = (await core("state_get", { key })) as { readonly value?: T } | null
    return found?.value
  },
  /** Keeps `value` under `key`. */
  set: async (key: string, value: unknown): Promise<void> => {
    await core("state_set", { key, value: value === undefined ? null : value })
  },
  /** Forgets `key`. */
  delete: async (key: string): Promise<void> => {
    await core("state_delete", { key })
  },
  /** Every value kept, by key. */
  all: (): Promise<Record<string, unknown>> =>
    core("state_all") as Promise<Record<string, unknown>>,
}

// --- Secrets ------------------------------------------------------------------------------------

/** The statuses whose answer has no body: a `Response` refuses one. */
const BODILESS = new Set([204, 205, 304])

/** The secrets of the person's vault, which a script uses and never reads. */
export const secrets = {
  /**
   * `fetch`, for a request that needs a secret: name it in a header as `{{NAME}}`, and the vault
   * makes the request with the value in its place. The script never has it, and the answer comes
   * back without it. `script.json` declares the names (`"secrets": ["ACME_TOKEN"]`), and the vault
   * sends one only to the addresses the person accepted.
   *
   * Once the person approved the script on the vault's page, its reads (`GET`, `HEAD`) and the
   * writes it declares (`"writes": ["POST https://api.acme.com/deploys"]`) leave alone; any other
   * request asks them first, and rejects when they say no. A dry run sends no write and resolves
   * an empty 204. It rejects when nothing was sent (the vault is locked, an address not accepted),
   * with why; a refusal of the service itself is a `Response`, as with `fetch`.
   *
   * ```ts
   * const answer = await secrets.fetch("https://api.acme.com/deploys", {
   *   headers: { Authorization: "Bearer {{ACME_TOKEN}}" },
   * })
   * const deploys = await answer.json()
   * ```
   *
   * Basic authentication is written in clear, the vault encodes it: `Basic me:{{ACME_TOKEN}}`.
   */
  fetch: async (url: string | URL, init: RequestInit = {}): Promise<Response> => {
    const request = new Request(url, init)
    const body =
      request.body === null ? null : Buffer.from(await request.arrayBuffer()).toString("base64")
    const answer = (await core("secret_fetch", {
      method: request.method,
      url: request.url,
      headers: Object.fromEntries(request.headers),
      body,
    })) as {
      readonly status: number
      readonly headers: Readonly<Record<string, string>>
      readonly body: string
    }
    return new Response(BODILESS.has(answer.status) ? null : Buffer.from(answer.body, "base64"), {
      status: answer.status,
      headers: answer.headers,
    })
  },
}

// --- Claude -------------------------------------------------------------------------------------

/**
 * A JSON Schema, the usual subset: `type`, `properties`, `required`, `additionalProperties`,
 * `items`, `enum`, `const`, `minimum`, `maximum`, `minLength`, `maxLength`, `pattern`,
 * `minItems`, `maxItems`, `anyOf`, `oneOf`, `allOf` and `$ref` to the schema's own
 * `$defs` / `definitions`.
 */
export type JsonSchema = boolean | { readonly [keyword: string]: unknown }

/** What `ask` takes. */
export interface AskOptions {
  /** `opus`, `sonnet`, `haiku` or a model id; Claude Code's default without one. */
  readonly model?: string
  /** How hard Claude thinks; Claude Code's default without one. */
  readonly effort?: "low" | "medium" | "high" | "xhigh" | "max"
  /**
   * Asks for JSON: the answer is parsed and checked against this JSON Schema, and Claude is told
   * what is wrong (twice at most) before the call rejects.
   */
  readonly schema?: JsonSchema
  /** Seconds to wait for the answer, 5 to 900; default 120. */
  readonly timeout?: number
}

const ASK_SECONDS = 120

/** `ask`: its text, or with `schema` the JSON value it gave. */
export interface Ask {
  <T = unknown>(prompt: string, options: AskOptions & { readonly schema: JsonSchema }): Promise<T>
  (prompt: string, options?: AskOptions & { readonly schema?: undefined }): Promise<string>
}

/**
 * Asks Claude one question and resolves with its answer: its text, or, with `schema`, the JSON
 * value it gave, parsed and checked. The session is isolated (no tool, none of my Claude Code
 * settings), linked to this run, and removed once it answered. Rejects with Claude's failure,
 * when the time ran out, or with what is wrong with its JSON after two corrections.
 *
 * ```ts
 * const title = await ask(`Give a title of 6 words to: ${text}`, { model: "haiku" })
 * const tags = await ask<Array<string>>(`Tag this: ${text}`, {
 *   schema: { type: "array", items: { type: "string" }, maxItems: 5 },
 * })
 * ```
 */
export const ask: Ask = (async (prompt: string, options: AskOptions = {}): Promise<unknown> => {
  if (typeof prompt !== "string" || prompt.trim() === "") {
    throw new Error("ask needs a question: ask(prompt, options).")
  }
  const timeout = secondsOf("ask", options.timeout, ASK_SECONDS, { min: 5, max: 900 })
  return core("ask", {
    prompt,
    timeout,
    ...(options.model === undefined ? {} : { model: options.model }),
    ...(options.effort === undefined ? {} : { effort: options.effort }),
    ...(options.schema === undefined ? {} : { schema: options.schema }),
  })
}) as Ask

// --- The `daive` argument ------------------------------------------------------------------------

/** Every function of `daive:core`: the second argument of a script's default export. */
export interface Daive {
  readonly input: Readonly<Record<string, unknown>>
  readonly target: TargetRef | null
  readonly cwd: string
  readonly dryRun: boolean
  readonly pageRun: PageRun | null
  readonly log: typeof log
  readonly exec: typeof exec
  readonly $: Dollar
  readonly git: CommandFunction
  readonly notify: typeof notify
  readonly recordEvent: typeof recordEvent
  readonly actions: typeof actions
  readonly scripts: typeof scripts
  readonly runs: typeof runs
  readonly targets: typeof targets
  readonly stores: typeof stores
  readonly state: typeof state
  readonly secrets: typeof secrets
  readonly ask: Ask
}

/** `daive:core` as one object: what a script's default export receives as `daive`. */
export const daive: Daive = Object.freeze({
  input,
  target,
  cwd,
  dryRun,
  pageRun,
  log,
  exec,
  $,
  git,
  notify,
  recordEvent,
  actions,
  scripts,
  runs,
  targets,
  stores,
  state,
  secrets,
  ask,
})

export default daive
