/**
 * The one file that knows agent-browser: where its program is, the environment it is given, and
 * what it prints. Commands leave through its standard input (`batch`), never as arguments: what
 * Claude types is not in a process's arguments, which every program of my account can list.
 */

import { createHash } from "node:crypto"
import { createRequire } from "node:module"
import { arch, platform } from "node:os"
import { ChildEnv, PluginContext, writeAtomically } from "@daive/sdk/server"
import { Context, Duration, Effect, FileSystem, Layer, Path, Schema, Stream } from "effect"
import { ChildProcess, ChildProcessSpawner } from "effect/process"

/** One command, as agent-browser takes it: its name, then its arguments. */
export type Command = ReadonlyArray<string>

const Reply = Schema.Struct({
  success: Schema.Boolean,
  error: Schema.optionalKey(Schema.NullOr(Schema.String)),
  result: Schema.optionalKey(Schema.Unknown),
})
export type Reply = typeof Reply.Type

const decodeReplies = Schema.decodeUnknownEffect(Schema.fromJsonString(Schema.Array(Reply)))

/** The program could not be run, or said something that is not an answer. */
export class ProgramFailed extends Schema.TaggedError<ProgramFailed>()("ProgramFailed", {
  reason: Schema.String,
}) {}

/** What the program is told it may never do. */
const POLICY = JSON.stringify({ default: "allow", deny: ["eval", "download", "upload"] })

/** How long one batch may take; its own waits end at 25 s. */
const BATCH_TIMEOUT = Duration.seconds(60)
/** A browser nobody drives closes itself. */
const IDLE_MS = Duration.toMillis(Duration.minutes(30))
const MAX_OUTPUT = 8_000_000

/** The package of the native program for this machine; Linux may come with either libc. */
const nativePackages = (): ReadonlyArray<string> =>
  platform() === "linux"
    ? [`@agent-browser/cli-linux-${arch()}-gnu`, `@agent-browser/cli-linux-${arch()}-musl`]
    : [`@agent-browser/cli-${platform()}-${arch()}`]

/** The program installed with this plugin, `null` when this machine has none. */
const installed = (): string | null => {
  let base: string
  try {
    base = createRequire(import.meta.url).resolve("agent-browser/package.json")
  } catch {
    return null
  }
  for (const name of nativePackages()) {
    try {
      return createRequire(base).resolve(`${name}/bin/agent-browser`)
    } catch {
      // Another libc's package.
    }
  }
  return null
}

export class AgentBrowser extends Context.Service<
  AgentBrowser,
  {
    /**
     * Runs `commands` in the browser named `browser`, started by the first one: one reply each, a
     * failed one included. `observe`: wait for the page to settle after a command that changes it.
     */
    readonly batch: (
      browser: string,
      commands: ReadonlyArray<Command>,
      options?: { readonly observe?: boolean },
    ) => Effect.Effect<ReadonlyArray<Reply>, ProgramFailed>
    /** Closes every browser this project's Daive started, one left by a crash included. */
    readonly closeAll: Effect.Effect<void>
    /** Removes what `batch` made outside the plugin's folders. */
    readonly release: Effect.Effect<void>
  }
>()("browser/AgentBrowser") {
  static readonly layer = Layer.effect(
    AgentBrowser,
    Effect.gen(function* () {
      const context = yield* PluginContext
      const childEnv = yield* ChildEnv
      const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path

      const home = path.join(context.dataDirectory, "home")
      const config = path.join(context.dataDirectory, "agent-browser.json")
      const policy = path.join(context.dataDirectory, "policy.json")
      // Short: a Unix socket's path holds about a hundred bytes.
      const namespace = createHash("sha256").update(context.dataDirectory).digest("hex").slice(0, 8)
      const sockets = `/tmp/daive-b-${namespace}`

      /** The files and folders it is given, written again at each start of the plugin. */
      const prepare = yield* Effect.cached(
        Effect.gen(function* () {
          yield* fs.makeDirectory(home, { recursive: true })
          yield* fs.makeDirectory(sockets, { recursive: true, mode: 0o700 })
          yield* fs.chmod(sockets, 0o700)
          // Its own settings file, empty: mine is never read.
          yield* writeAtomically(config, "{}")
          yield* writeAtomically(policy, POLICY)
        }).pipe(
          Effect.provideService(FileSystem.FileSystem, fs),
          Effect.provideService(Path.Path, path),
          Effect.mapError((error) => new ProgramFailed({ reason: String(error) })),
        ),
      )

      /** In production the program installed with the plugin; elsewhere only one of the `PATH`. */
      const program = Effect.gen(function* () {
        if (context.mode === "production") return installed()
        for (const folder of (childEnv.base.PATH ?? "").split(":")) {
          if (!folder.startsWith("/")) continue
          const file = path.join(folder, "agent-browser")
          if (yield* fs.exists(file).pipe(Effect.orElseSucceed(() => false))) return file
        }
        return null
      })

      const environment = {
        ...childEnv.base,
        // Its own folder in the real app; a sandbox's `HOME` is already a temporary one.
        ...(context.mode === "production" ? { HOME: home } : {}),
        AGENT_BROWSER_SOCKET_DIR: sockets,
        AGENT_BROWSER_NAMESPACE: namespace,
        AGENT_BROWSER_CONFIG: config,
        AGENT_BROWSER_ACTION_POLICY: policy,
        AGENT_BROWSER_IDLE_TIMEOUT_MS: String(IDLE_MS),
        // Without it, an `alert` closes by itself and nobody reads it.
        AGENT_BROWSER_NO_AUTO_DIALOG: "1",
        AGENT_BROWSER_NO_WEBMCP: "1",
        AGENT_BROWSER_NO_VERSION_CHECK: "1",
      }

      const run = (args: ReadonlyArray<string>, input: string) =>
        Effect.gen(function* () {
          yield* prepare
          const file = yield* program
          if (file === null) {
            return yield* new ProgramFailed({
              reason: "agent-browser has no version for this machine.",
            })
          }
          return yield* Effect.scoped(
            Effect.gen(function* () {
              const handle = yield* spawner.spawn(
                ChildProcess.make(file, [...args], {
                  cwd: context.dataDirectory,
                  env: { ...childEnv.base, ...environment },
                  extendEnv: false,
                  stdin: Stream.make(new TextEncoder().encode(input)),
                }),
              )
              const [out, err] = yield* Effect.all(
                [
                  Stream.mkString(Stream.decodeText(handle.stdout)),
                  Stream.mkString(Stream.decodeText(handle.stderr)),
                  handle.exitCode,
                ],
                { concurrency: "unbounded" },
              )
              return { out: out.slice(0, MAX_OUTPUT), err: err.slice(-2000) }
            }),
          ).pipe(
            Effect.mapError((error) => new ProgramFailed({ reason: error.message })),
            Effect.timeoutOrElse({
              duration: BATCH_TIMEOUT,
              orElse: () =>
                Effect.fail(new ProgramFailed({ reason: "The browser did not answer." })),
            }),
          )
        })

      return AgentBrowser.of({
        batch: Effect.fn("browser.AgentBrowser.batch")(function* (browser, commands, options) {
          const { out, err } = yield* run(
            [
              "--json",
              ...(options?.observe === true ? ["--observe"] : []),
              "--session",
              browser,
              "batch",
            ],
            JSON.stringify(commands),
          )
          return yield* decodeReplies(out).pipe(
            Effect.mapError(
              () => new ProgramFailed({ reason: (err.trim() || out.trim()).slice(0, 2000) }),
            ),
          )
        }),
        closeAll: run(["close", "--all"], "").pipe(Effect.ignore),
        // The folder of the sockets holds nothing once every browser is closed.
        release: fs.remove(sockets, { recursive: true }).pipe(Effect.ignore),
      })
    }),
  )
}
