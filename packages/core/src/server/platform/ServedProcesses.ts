import { request } from "node:http"
import { join } from "node:path"
import { PlatformMessages, Refused } from "@daive/sdk/contracts"
import {
  type RunningProcess,
  SERVED_OUTPUT_TAIL,
  type ServedEnd,
  type ServedIdle,
  type ServedProcessOptions,
} from "@daive/sdk/server"
import {
  Context,
  Deferred,
  Duration,
  Effect,
  Fiber,
  FileSystem,
  Layer,
  Redacted,
  Ref,
  Schema,
  type Scope,
  Stream,
} from "effect"
import { ChildProcess, ChildProcessSpawner } from "effect/process"
import {
  type FileSpec,
  Home,
  type HomeFileTooNew,
  type JsonFile,
  PLUGINS_DATA_FOLDER,
} from "./Home.ts"
import { Redactor } from "./Redactor.ts"
import {
  beatsIn,
  IDLE_START,
  type IdleCount,
  type IdleLimits,
  idleBeat,
  idleOver,
  SERVED_BEAT,
} from "./servedIdle.ts"

/** The file of a plugin's data that lists the processes Daive runs for it. */
export const SERVED_FILE = ".served.json"

/** How long a group has after SIGTERM before SIGKILL. */
const KILL_AFTER = Duration.seconds(3)

/** How long a process may take to answer its health, unless it says otherwise. */
const READY_DEFAULT = Duration.seconds(60)

/** How long one ask of its health may take. */
const HEALTH_ASK_MS = 2_000

/** How long between two asks of its health while it starts. */
const HEALTH_PAUSE = Duration.millis(100)

/** How often a group being stopped is looked at, until it is gone. */
const GROUP_POLL = Duration.millis(50)

/** One process Daive runs for a plugin: enough to find it again once that Daive died. */
const ServedRecord = Schema.Struct({
  name: Schema.String,
  /** The process, which leads its own group: the group's id too. */
  pid: Schema.Int,
  /** The server that started it. */
  server: Schema.Int,
  socket: Schema.String,
  health: Schema.String,
})
type ServedRecord = typeof ServedRecord.Type

const ServedFile = Schema.Struct({
  version: Schema.Literal(1),
  processes: Schema.Array(ServedRecord),
})
type ServedFile = typeof ServedFile.Type

const SERVED_SPEC: FileSpec<ServedFile, typeof ServedFile.Encoded> = {
  schema: ServedFile,
  version: 1,
  empty: { version: 1, processes: [] },
}

/** The name of the home of the file of `plugin`'s processes. */
const servedFileOf = (plugin: string) => join(PLUGINS_DATA_FOLDER, plugin, SERVED_FILE)

/** Whether a signal reaches `target` (a process, or a group when negative). */
const reaches = (target: number): boolean => {
  try {
    process.kill(target, 0)
    return true
  } catch (error) {
    // It runs, as someone else's.
    return error instanceof Error && "code" in error && error.code === "EPERM"
  }
}

/** Sends `signal` to the group `group`, nothing when it is gone. */
const signalGroup = (group: number, signal: NodeJS.Signals) => {
  try {
    process.kill(-group, signal)
  } catch {
    // Gone already.
  }
}

/** Whether a `GET` of `path` on the Unix socket `socket` answers 2xx within `ms`. */
export const answers = (socket: string, path: string, ms: number = HEALTH_ASK_MS) =>
  Effect.callback<boolean>((resume) => {
    let done = false
    const settle = (ok: boolean) => {
      if (done) return
      done = true
      resume(Effect.succeed(ok))
    }
    const asked = request({ socketPath: socket, path, method: "GET", timeout: ms }, (answer) => {
      answer.resume()
      const status = answer.statusCode ?? 0
      settle(status >= 200 && status < 300)
    })
    asked.on("timeout", () => {
      asked.destroy()
      settle(false)
    })
    asked.on("error", () => settle(false))
    asked.end()
    return Effect.sync(() => {
      done = true
      asked.destroy()
    })
  })

/** Stops the group `group` of a process this server did not start: SIGTERM, then SIGKILL after 3 s. */
const stopGroup = (group: number) =>
  Effect.gen(function* () {
    signalGroup(group, "SIGTERM")
    const gone = Effect.gen(function* () {
      while (reaches(-group)) yield* Effect.sleep(GROUP_POLL)
    })
    const left = yield* Effect.timeoutOption(gone, KILL_AFTER)
    if (left._tag === "None") {
      signalGroup(group, "SIGKILL")
      yield* Effect.timeoutOption(gone, KILL_AFTER)
    }
  })

/**
 * Waits until nobody has used the process for long enough (`ServedIdle`), counted in beats: one
 * `beat` each (30 seconds), a beat counting as one whatever time passed since the last. Ends when
 * it is time to stop the process.
 */
export const untilIdle = (
  idle: ServedIdle,
  beat: Effect.Effect<void> = Effect.sleep(SERVED_BEAT),
) =>
  Effect.scoped(
    Effect.gen(function* () {
      const open = yield* Ref.make(0)
      const busy = yield* Ref.make(false)
      yield* Effect.forkScoped(Stream.runForEach(idle.open, (now) => Ref.set(open, now)))
      yield* Effect.forkScoped(Stream.runForEach(idle.busy, (now) => Ref.set(busy, now)))
      const limits: IdleLimits = { quiet: beatsIn(idle.after), alone: beatsIn(idle.busyAtMost) }
      let count: IdleCount = IDLE_START
      while (!idleOver(count, limits)) {
        yield* beat
        count = idleBeat(count, { open: yield* Ref.get(open), busy: yield* Ref.get(busy) })
      }
    }),
  )

/** The environment of a served process as given, a secret refused: a bug of the plugin. */
const plainEnvOf = (env: ServedProcessOptions["env"]) =>
  Effect.suspend(() => {
    const plain: Record<string, string> = {}
    for (const [name, value] of Object.entries(env)) {
      if (Redacted.isRedacted(value)) {
        return Effect.die(
          new Error(`A served process gets no secret in its environment, and ${name} is one.`),
        )
      }
      plain[name] = value
    }
    return Effect.succeed(plain)
  })

export interface ServedProcessesOptions {
  /** One beat of the idle count: 30 seconds (tests use a shorter one). */
  readonly beat?: Duration.Input
}

/**
 * The long processes of the plugins (`ServedProcess` of the SDK, bound to each plugin by
 * `app/PluginEnvLive.ts`). Each is started in a group of its own with the environment its plugin
 * built through `ChildEnv` (`extendEnv: false`), is ready once its health answers on its socket,
 * keeps the end of its output, and is stopped with its whole group: by its plugin, with the scope
 * it was started in, or once nobody uses it.
 *
 * Each is written in `data/<plugin>/.served.json` while it runs, with the server that started it.
 * When the layer is built (Daive starts), a process listed there whose server is dead and whose
 * socket still answers its health is the orphan of a Daive that died at once: its group is
 * stopped. One that no longer answers is forgotten, its id perhaps another's by now.
 */
export class ServedProcesses extends Context.Service<
  ServedProcesses,
  {
    readonly start: (
      plugin: string,
      options: ServedProcessOptions,
    ) => Effect.Effect<RunningProcess, Refused, Scope.Scope>
  }
>()("@daive/core/server/platform/ServedProcesses") {
  static readonly layerWith = (
    options: ServedProcessesOptions = {},
  ): Layer.Layer<
    ServedProcesses,
    never,
    Home | Redactor | FileSystem.FileSystem | ChildProcessSpawner.ChildProcessSpawner
  > =>
    Layer.effect(
      ServedProcesses,
      Effect.gen(function* () {
        const home = yield* Home
        const fs = yield* FileSystem.FileSystem
        const redactor = yield* Redactor
        const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
        const server = process.pid
        const beat = Effect.sleep(options.beat ?? SERVED_BEAT)

        const fileOf = (plugin: string): Effect.Effect<JsonFile<ServedFile>, HomeFileTooNew> =>
          home.file(servedFileOf(plugin), SERVED_SPEC)

        /** Changes the list of `plugin`'s processes; a file too new for this Daive is left alone. */
        const edit = (
          plugin: string,
          change: (processes: ReadonlyArray<ServedRecord>) => ReadonlyArray<ServedRecord>,
        ) =>
          home.dataOf(plugin).pipe(
            Effect.andThen(fileOf(plugin)),
            Effect.flatMap((file) =>
              file.update((now) => ({ version: 1 as const, processes: change(now.processes) })),
            ),
            Effect.asVoid,
            Effect.catchTag("HomeFileTooNew", () => Effect.void),
          )

        // The orphans of a Daive that died at once.
        const plugins = yield* fs
          .readDirectory(join(home.directory, PLUGINS_DATA_FOLDER))
          .pipe(Effect.orElseSucceed((): ReadonlyArray<string> => []))
        yield* Effect.forEach(
          plugins,
          (plugin) =>
            Effect.gen(function* () {
              const there = yield* fs
                .exists(join(home.directory, servedFileOf(plugin)))
                .pipe(Effect.orElseSucceed(() => false))
              if (!there) return
              const file = yield* fileOf(plugin)
              const orphans = (yield* file.read).processes.filter(
                (one) => one.server !== server && !reaches(one.server),
              )
              yield* Effect.forEach(
                orphans,
                (orphan) =>
                  Effect.gen(function* () {
                    if (!(yield* answers(orphan.socket, orphan.health))) return
                    yield* Effect.logInfo("A process of a Daive that died is stopped").pipe(
                      Effect.annotateLogs({ plugin, name: orphan.name, pid: orphan.pid }),
                    )
                    yield* stopGroup(orphan.pid)
                  }),
                { concurrency: "unbounded", discard: true },
              )
              yield* edit(plugin, (processes) =>
                processes.filter((one) => !orphans.some((orphan) => orphan.pid === one.pid)),
              )
            }).pipe(Effect.catchTag("HomeFileTooNew", () => Effect.void)),
          { concurrency: "unbounded", discard: true },
        )

        const start = Effect.fn("platform.ServedProcesses.start")(function* (
          plugin: string,
          options: ServedProcessOptions,
        ) {
          const childEnv = yield* plainEnvOf(options.env)
          const handle = yield* spawner
            .spawn(
              ChildProcess.make(options.command, [...options.args], {
                ...(options.cwd === undefined ? {} : { cwd: options.cwd }),
                env: childEnv,
                extendEnv: false,
                detached: true,
                stdin: "ignore",
                killSignal: "SIGTERM",
                forceKillAfter: KILL_AFTER,
              }),
            )
            .pipe(
              Effect.mapError(
                () =>
                  new Refused({
                    message: PlatformMessages.text("servedNotStarted", { name: options.name }),
                  }),
              ),
            )
          const pid = Number(handle.pid)

          // The end of what it writes, kept raw twice as long so that a secret cut at the start
          // of the tail is still whole when it is scrubbed.
          let tail = ""
          const decoder = new TextDecoder()
          const drain = yield* Effect.forkScoped(
            Stream.runForEach(handle.all, (chunk) =>
              Effect.sync(() => {
                tail = (tail + decoder.decode(chunk, { stream: true })).slice(
                  -2 * SERVED_OUTPUT_TAIL,
                )
              }),
            ).pipe(Effect.ignore),
          )
          const output = Effect.map(redactor.scrubber, (scrub) =>
            scrub(tail).slice(-SERVED_OUTPUT_TAIL),
          )

          const ended = yield* Deferred.make<ServedEnd>()
          const why = yield* Ref.make<"Stopped" | "Idle" | null>(null)
          const forget = edit(plugin, (processes) => processes.filter((one) => one.pid !== pid))
          // Whole once begun: its line is forgotten before anyone hears that it ended.
          const stopFor = (reason: "Stopped" | "Idle") =>
            Effect.uninterruptible(
              Effect.gen(function* () {
                yield* Ref.update(why, (now) => now ?? reason)
                yield* Effect.ignore(
                  handle.kill({ killSignal: "SIGTERM", forceKillAfter: KILL_AFTER }),
                )
                yield* forget
                yield* Deferred.succeed(ended, { _tag: (yield* Ref.get(why)) ?? reason })
              }),
            )
          // Before the spawner's own release: the group is stopped and its line forgotten.
          yield* Effect.addFinalizer(() => stopFor("Stopped"))

          yield* edit(plugin, (processes) => [
            ...processes.filter((one) => one.pid !== pid),
            { name: options.name, pid, server, socket: options.socket, health: options.health },
          ])
          yield* Effect.forkScoped(
            Effect.gen(function* () {
              const status = yield* Effect.option(handle.exitStatus)
              yield* forget
              const reason = yield* Ref.get(why)
              yield* Deferred.succeed(
                ended,
                reason !== null
                  ? { _tag: reason }
                  : {
                      _tag: "Exited",
                      code:
                        status._tag === "Some" && status.value._tag === "Exited"
                          ? Number(status.value.code)
                          : null,
                      signal:
                        status._tag === "Some" && status.value._tag === "Signaled"
                          ? status.value.signal
                          : null,
                    },
              )
            }),
          )

          // Ready once its health answers; refused when it ends first or takes too long.
          const deadline = options.ready ?? READY_DEFAULT
          const healthy = Effect.gen(function* () {
            while (!(yield* answers(options.socket, options.health))) {
              yield* Effect.sleep(HEALTH_PAUSE)
            }
            return "ready" as const
          })
          const outcome = yield* Effect.raceFirst(
            Effect.map(Effect.timeoutOption(healthy, deadline), (ready) =>
              ready._tag === "Some" ? ready.value : ("late" as const),
            ),
            Effect.as(Deferred.await(ended), "ended" as const),
          )
          if (outcome !== "ready") {
            yield* stopFor("Stopped")
            // What it wrote last, once its outputs are closed.
            yield* Effect.timeoutOption(Effect.ignore(Fiber.join(drain)), Duration.seconds(1))
            const text = yield* output
            return yield* new Refused({
              message:
                outcome === "late"
                  ? PlatformMessages.text("servedNotReady", {
                      name: options.name,
                      ms: Duration.toMillis(deadline),
                      output: text,
                    })
                  : PlatformMessages.text("servedEndedEarly", { name: options.name, output: text }),
            })
          }

          const idle = options.idle
          if (idle !== undefined) {
            yield* Effect.forkScoped(
              Effect.raceFirst(
                Effect.andThen(untilIdle(idle, beat), stopFor("Idle")),
                Deferred.await(ended),
              ),
            )
          }

          return {
            pid,
            output,
            stop: stopFor("Stopped"),
            ended: Deferred.await(ended),
          } satisfies RunningProcess
        })

        return ServedProcesses.of({ start })
      }),
    )

  static readonly layer = ServedProcesses.layerWith()
}
