import { literal, WorkspacesMessages } from "@daive/sdk/contracts"
import { ChildEnv } from "@daive/sdk/server"
import { Effect, Fiber, Layer, Option, Semaphore, Stream } from "effect"
import { ChildProcess, ChildProcessSpawner } from "effect/process"
import { gitReasonOf } from "../domain/workspacesFile.ts"
import { GitFailed, type GitObjects, type GitOptions, GitRunner } from "../ports/GitRunner.ts"

/**
 * The real `GitRunner`: git never through a shell, never
 * with the server's environment.
 *
 * - `git --no-pager --no-optional-locks --literal-pathspecs <args>`, stdin closed (but for
 *   `literalPathspecs: false`: `check-ignore` refuses the flag and takes paths anyway);
 * - the environment of `ChildEnv.forGit` (`extendEnv: false`): no `GIT_*` of the server, `LC_ALL=C`,
 *   no prompt, and config forced through `GIT_CONFIG_COUNT` (read after every config file, key and
 *   value apart so that no name smuggles a value in): no hook, no fsmonitor, no pager, no colour,
 *   no `ext::` transport, and every `filter.<driver>` turned off, so that a status or a diff never
 *   runs a command a `.git/config` or a `.gitattributes` holds;
 * - but a command that writes a checkout (`worktree add`, `checkout`, `switch`, `merge`, `reset`),
 *   in the real Daive (`layerForPerson`), runs the drivers the person's own config defines (global
 *   and system scopes), as the same command in their terminal would: a git-lfs repository gets its
 *   files, not their pointers. A driver that the repository's config (local or worktree scope, or a
 *   file it includes) names stays off, even one the person defines too: what a session may write
 *   into `.git/config` never runs from Daive. A driver defined in the repository alone (git-crypt
 *   writes its own there) therefore leaves its files as they are stored. The sandbox and the tests
 *   (`layer`) keep every driver off, for every command;
 * - its output read up to `maxBytes` (4 MiB): beyond, git is stopped and `truncated` says so;
 * - stopped after `timeout` (20 s);
 * - at most 4 commands at once per folder.
 *
 * Real git everywhere: tests and the sandbox run this adapter too.
 */

const BASE_ARGS = ["--no-pager", "--no-optional-locks"]
/** Paths given to git are paths, never patterns; but for a command that refuses the flag. */
const LITERAL = "--literal-pathspecs"

/** Config forced on top of `ChildEnv.forGit`'s, whatever a repository says. */
const SAFE_CONFIG: ReadonlyArray<readonly [string, string]> = [
  ["core.hooksPath", "/dev/null"],
  ["core.fsmonitor", "false"],
  ["core.pager", "cat"],
  ["color.ui", "false"],
  ["status.submoduleSummary", "false"],
  ["protocol.ext.allow", "never"],
]

export const DEFAULT_TIMEOUT = "20 seconds"
export const DEFAULT_MAX_BYTES = 4 * 1024 * 1024
/** What is kept of what git writes on stderr: enough for its reason. */
const STDERR_AT_MOST = 16 * 1024
/** Commands at once in one folder. */
const PER_FOLDER = 4
/**
 * Commands that never read a file of the work tree, so never run a filter: no need to look the
 * drivers up first. Every other command does, each time (a session may add one at any moment).
 */
const FILTER_FREE: ReadonlySet<string> = new Set([
  "config",
  "rev-parse",
  "rev-list",
  "symbolic-ref",
  "for-each-ref",
  "merge-base",
  "init",
  "fetch",
  "push",
  "branch",
  "remote",
  "log",
])

const filterFree = (args: ReadonlyArray<string>) =>
  FILTER_FREE.has(args[0] ?? "") ||
  (args[0] === "worktree" && (args[1] === "list" || args[1] === "prune"))

/** Commands that write files of a work tree from the repository: a checkout. */
const CHECKOUT_WRITERS: ReadonlySet<string> = new Set(["checkout", "switch", "merge", "reset"])

export const writesCheckout = (args: ReadonlyArray<string>): boolean =>
  CHECKOUT_WRITERS.has(args[0] ?? "") || (args[0] === "worktree" && args[1] === "add")

/** The config scopes that are the person's own, never the repository's. */
export const PERSON_SCOPES: ReadonlySet<string> = new Set(["system", "global"])

/**
 * The config that turns off the filter drivers of `listing` (`git config --show-scope --name-only
 * -z --get-regexp ^filter\.`: scope and name, each ended by a NUL): an empty command applies no
 * filter, and a filter no longer `required` does not fail for it. A driver every key of which comes
 * from a scope of `keep` stays as configured; any other is turned off.
 */
export const filtersOff = (
  listing: string,
  keep: ReadonlySet<string> = new Set(),
): ReadonlyArray<readonly [string, string]> => {
  const parts = listing.split("\0")
  const named = new Set<string>()
  const foreign = new Set<string>()
  for (let at = 0; at + 1 < parts.length; at += 2) {
    const scope = parts[at] ?? ""
    const name = parts[at + 1] ?? ""
    const last = name.lastIndexOf(".")
    if (!name.startsWith("filter.") || last <= "filter.".length) continue
    const driver = name.slice("filter.".length, last)
    named.add(driver)
    if (!keep.has(scope)) foreign.add(driver)
  }
  const drivers = [...named].filter((driver) => foreign.has(driver))
  return drivers.flatMap((driver) => [
    [`filter.${driver}.clean`, ""] as const,
    [`filter.${driver}.smudge`, ""] as const,
    [`filter.${driver}.process`, ""] as const,
    [`filter.${driver}.required`, "false"] as const,
  ])
}

/** `base` (`ChildEnv.forGit`) with `config` appended to its forced config, and no pager. */
export const gitEnvWith = (
  base: Readonly<Record<string, string>>,
  config: ReadonlyArray<readonly [string, string]>,
): Record<string, string> => {
  const known = Number(base.GIT_CONFIG_COUNT ?? "0")
  const from = Number.isInteger(known) && known >= 0 ? known : 0
  const env: Record<string, string> = {
    ...base,
    GIT_OPTIONAL_LOCKS: "0",
    GIT_PAGER: "cat",
    PAGER: "cat",
    GIT_CONFIG_COUNT: String(from + config.length),
  }
  config.forEach(([key, value], index) => {
    env[`GIT_CONFIG_KEY_${from + index}`] = key
    env[`GIT_CONFIG_VALUE_${from + index}`] = value
  })
  return env
}

/** `env` with the objects and the index of `objects`, when given: nothing else changes. */
export const withObjects = (
  env: Record<string, string>,
  objects: GitObjects | undefined,
): Record<string, string> =>
  objects === undefined
    ? env
    : {
        ...env,
        GIT_OBJECT_DIRECTORY: objects.store,
        GIT_ALTERNATE_OBJECT_DIRECTORIES: objects.alternate,
        ...(objects.index === undefined ? {} : { GIT_INDEX_FILE: objects.index }),
      }

/** The first `limit` bytes of `stream`, and whether it had more (then it is not read further). */
const readBounded = <E>(stream: Stream.Stream<Uint8Array, E>, limit: number) =>
  Effect.suspend(() => {
    const chunks: Array<Uint8Array> = []
    let size = 0
    let cut = false
    return Stream.runForEachWhile(stream, (chunk) =>
      Effect.sync(() => {
        const room = limit - size
        if (chunk.length > room) {
          chunks.push(chunk.subarray(0, room))
          size = limit
          cut = true
          return false
        }
        chunks.push(chunk)
        size += chunk.length
        return true
      }),
    ).pipe(
      Effect.map(() => {
        const bytes = new Uint8Array(size)
        let at = 0
        for (const chunk of chunks) {
          bytes.set(chunk, at)
          at += chunk.length
        }
        return { text: new TextDecoder().decode(bytes), cut }
      }),
    )
  })

const failed = (reason: string, exitCode: number | null) =>
  new GitFailed({
    message:
      reason === ""
        ? WorkspacesMessages.text("gitExited", { code: String(exitCode ?? "?") })
        : literal(reason),
    exitCode,
  })

/**
 * The runner. `personFilters`: a command that writes a checkout runs the filter drivers of the
 * person's own config (the real Daive); else every driver is off for every command.
 */
const make = (options: { readonly personFilters: boolean }) =>
  Layer.effect(
    GitRunner,
    Effect.gen(function* () {
      const childEnv = yield* ChildEnv
      const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
      const folders = new Map<string, Semaphore.Semaphore>()

      const semaphoreOf = (cwd: string) => {
        const known = folders.get(cwd)
        if (known !== undefined) return known
        const made = Semaphore.makeUnsafe(PER_FOLDER)
        folders.set(cwd, made)
        return made
      }

      /** Runs git once, with `config` forced on top of the safe config. */
      const exec = (
        cwd: string,
        args: ReadonlyArray<string>,
        config: ReadonlyArray<readonly [string, string]>,
        maxBytes: number,
        literal = true,
        objects?: GitObjects,
      ) =>
        Effect.gen(function* () {
          const handle = yield* spawner.spawn(
            ChildProcess.make("git", [...BASE_ARGS, ...(literal ? [LITERAL] : []), ...args], {
              cwd,
              env: withObjects(gitEnvWith(childEnv.forGit, [...SAFE_CONFIG, ...config]), objects),
              extendEnv: false,
              stdin: "ignore",
            }),
          )
          const stderr = yield* Effect.forkScoped(readBounded(handle.stderr, STDERR_AT_MOST))
          const stdout = yield* readBounded(handle.stdout, maxBytes)
          // Cut: git is stopped with the scope, its exit code is no answer.
          if (stdout.cut) return { stdout: stdout.text, exitCode: 0, truncated: true, stderr: "" }
          const exitCode = yield* handle.exitCode
          const errors = yield* Fiber.join(stderr)
          return {
            stdout: stdout.text,
            exitCode: Number(exitCode),
            truncated: false,
            stderr: errors.text,
          }
        }).pipe(Effect.scoped)

      /**
       * The filter drivers `cwd`'s config names now, turned off (but the person's own for a command
       * that writes a checkout, in the real Daive). When they cannot be read, the command does not
       * run: it fails closed.
       */
      const filtersOf = (cwd: string, args: ReadonlyArray<string>) =>
        Effect.gen(function* () {
          if (filterFree(args)) return []
          const listed = yield* exec(
            cwd,
            ["config", "--show-scope", "--name-only", "-z", "--get-regexp", "^filter\\."],
            [],
            64 * 1024,
          )
          // 1: no filter is named.
          if (listed.exitCode === 1) return []
          if (listed.exitCode !== 0 || listed.truncated) {
            return yield* failed(gitReasonOf(listed.stderr), listed.exitCode)
          }
          return filtersOff(
            listed.stdout,
            options.personFilters && writesCheckout(args) ? PERSON_SCOPES : new Set(),
          )
        })

      const runOnce = (cwd: string, args: ReadonlyArray<string>, options?: GitOptions) =>
        semaphoreOf(cwd).withPermits(1)(
          Effect.gen(function* () {
            const config = yield* filtersOf(cwd, args)
            const output = yield* exec(
              cwd,
              args,
              config,
              options?.maxBytes ?? DEFAULT_MAX_BYTES,
              options?.literalPathspecs !== false,
              options?.objects,
            )
            const ok = options?.okExitCodes ?? [0]
            if (!output.truncated && !ok.includes(output.exitCode)) {
              return yield* failed(gitReasonOf(output.stderr), output.exitCode)
            }
            return {
              stdout: output.stdout,
              exitCode: output.exitCode,
              truncated: output.truncated,
            }
          }).pipe(
            Effect.catchTag("PlatformError", (error) =>
              Effect.fail(failed(gitReasonOf(error.message) || "git could not run", null)),
            ),
            Effect.timeoutOption(options?.timeout ?? DEFAULT_TIMEOUT),
            Effect.flatMap(
              Option.match({
                onNone: () =>
                  Effect.fail(
                    new GitFailed({
                      message: WorkspacesMessages.text("gitTimedOut", {
                        command: args[0] ?? "git",
                      }),
                      exitCode: null,
                    }),
                  ),
                onSome: Effect.succeed,
              }),
            ),
          ),
        )

      return GitRunner.of({
        // The process's span says the git command and its exit code, never its other arguments.
        run: Effect.fn("workspaces.GitRunner.run")(function* (cwd, args, options) {
          const command = args[0] ?? ""
          yield* Effect.annotateCurrentSpan({
            "process.command": "git",
            "git.command": /^[a-z][a-z-]{0,30}$/.test(command) ? command : "other",
          })
          const output = yield* runOnce(cwd, args, options).pipe(
            Effect.tapError((failed) =>
              failed.exitCode === null
                ? Effect.void
                : Effect.annotateCurrentSpan("process.exitCode", failed.exitCode),
            ),
          )
          yield* Effect.annotateCurrentSpan("process.exitCode", output.exitCode)
          return output
        }),
      })
    }),
  )

export const NodeGit = {
  /** Every filter driver off, for every command: the sandbox and the tests. */
  layer: make({ personFilters: false }),
  /** The real Daive's: a checkout runs the filter drivers of the person's own config. */
  layerForPerson: make({ personFilters: true }),
}
