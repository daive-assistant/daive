import { literal, WorkspacesMessages } from "@daive/sdk/contracts"
import { ChildEnv } from "@daive/sdk/server"
import { Effect, Fiber, Layer, Option, Semaphore, Stream } from "effect"
import { ChildProcess, ChildProcessSpawner } from "effect/process"
import { gitReasonOf } from "../domain/workspacesFile.ts"
import { GitFailed, type GitOptions, GitRunner } from "../ports/GitRunner.ts"

/**
 * The real `GitRunner`: git never through a shell, never
 * with the server's environment.
 *
 * - `git --no-pager --no-optional-locks --literal-pathspecs <args>`, stdin closed;
 * - the environment of `ChildEnv.forGit` (`extendEnv: false`): no `GIT_*` of the server, `LC_ALL=C`,
 *   no prompt, and config forced through `GIT_CONFIG_COUNT` (read after every config file, key and
 *   value apart so that no name smuggles a value in): no hook, no fsmonitor, no pager, no colour,
 *   no `ext::` transport, and every `filter.<driver>` the repository names turned off, so that a
 *   status or a diff never runs a command a `.git/config` or a `.gitattributes` holds;
 * - its output read up to `maxBytes` (4 MiB): beyond, git is stopped and `truncated` says so;
 * - stopped after `timeout` (20 s);
 * - at most 4 commands at once per folder.
 *
 * Real git everywhere: tests and the sandbox run this adapter too.
 */

const BASE_ARGS = ["--no-pager", "--no-optional-locks", "--literal-pathspecs"]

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

/**
 * The config that turns off every filter driver of `names` (`filter.lfs.process`…, as `git config
 * --name-only -z --get-regexp ^filter\.` lists them): an empty command applies no filter, and a
 * filter no longer `required` does not fail for it.
 */
export const filtersOff = (names: string): ReadonlyArray<readonly [string, string]> => {
  const drivers = new Set(
    names.split("\0").flatMap((name) => {
      const last = name.lastIndexOf(".")
      return name.startsWith("filter.") && last > "filter.".length
        ? [name.slice("filter.".length, last)]
        : []
    }),
  )
  return [...drivers].flatMap((driver) => [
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

export const NodeGit = {
  layer: Layer.effect(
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
      ) =>
        Effect.gen(function* () {
          const handle = yield* spawner.spawn(
            ChildProcess.make("git", [...BASE_ARGS, ...args], {
              cwd,
              env: gitEnvWith(childEnv.forGit, [...SAFE_CONFIG, ...config]),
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
       * The filter drivers `cwd`'s config names now, turned off. When they cannot be read, the
       * command does not run: it fails closed.
       */
      const filtersOf = (cwd: string, args: ReadonlyArray<string>) =>
        Effect.gen(function* () {
          if (filterFree(args)) return []
          const listed = yield* exec(
            cwd,
            ["config", "--name-only", "-z", "--get-regexp", "^filter\\."],
            [],
            64 * 1024,
          )
          // 1: no filter is named.
          if (listed.exitCode === 1) return []
          if (listed.exitCode !== 0 || listed.truncated) {
            return yield* failed(gitReasonOf(listed.stderr), listed.exitCode)
          }
          return filtersOff(listed.stdout)
        })

      const runOnce = (cwd: string, args: ReadonlyArray<string>, options?: GitOptions) =>
        semaphoreOf(cwd).withPermits(1)(
          Effect.gen(function* () {
            const config = yield* filtersOf(cwd, args)
            const output = yield* exec(cwd, args, config, options?.maxBytes ?? DEFAULT_MAX_BYTES)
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
  ),
}
