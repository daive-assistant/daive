import { constants } from "node:os"
import { COMMAND_OUTPUT_LIMIT, type CommandEnd } from "@daive/sdk/contracts"
import { ChildEnv } from "@daive/sdk/server"
import { Context, Deferred, Duration, Effect, Fiber, Layer, Option, Ref, Stream } from "effect"
import { ChildProcess, ChildProcessSpawner } from "effect/process"
import { beyondBase } from "./childEnvAllowList.ts"
import { NOTHING_PRINTED, type Printed, printedAfter, shellCallOf } from "./commandOutput.ts"

/** How often what a command printed is handed on while it runs, when it changed. */
const SHOW_EVERY = Duration.millis(250)
/** How long a command gets to end after SIGTERM, before SIGKILL. */
const KILL_GRACE = Duration.seconds(2)
/** How long what a command left in the background may keep its output open once it exited. */
const DRAIN_GRACE = Duration.seconds(1)

/** What each stream of a command printed so far. */
export interface Outputs {
  readonly stdout: Printed
  readonly stderr: Printed
}

/** How a command ended, and what it printed. */
export interface CommandRan {
  readonly end: CommandEnd
  readonly outputs: Outputs
}

/** What `ShellCommands.run` is given. */
export interface ShellRun {
  /** The folder it runs in. */
  readonly cwd: string
  /** One command line, run by my own shell. */
  readonly command: string
  /** How long it may run before it is stopped (`COMMAND_MINUTES` for "Run it myself"). */
  readonly limit: Duration.Input
  /**
   * Added to the script's environment (`ChildEnv.forScript`), without any name `BASE_ALLOW`
   * covers: the base keeps its own, `PATH` first.
   */
  readonly env?: Readonly<Record<string, string>>
  /** Stops it when it is done ("Run it myself"'s Stop). */
  readonly stop?: Deferred.Deferred<void>
  /** Told what it printed so far, every 250 ms when it changed. */
  readonly onPrinted?: (now: Outputs) => Effect.Effect<void>
  /**
   * Told each piece it prints as it comes, either stream, never cut (a worktree's setup, into its
   * run's log, which keeps its own cap).
   */
  readonly onChunk?: (chunk: string) => Effect.Effect<void>
}

/** The number of each signal, by its name (`SIGTERM` → 15). */
const signalNumbers = constants.signals as Readonly<Record<string, number>>

/**
 * The one piece that runs a command line in my own shell (`shellCallOf`): in a folder, without a
 * terminal, stdin closed, an environment built by `ChildEnv` for a script (no secret of the vault,
 * a `PATH` of absolute folders only), its process group stopped at its end, past its limit, on
 * `stop`, or when the fiber that runs it is interrupted. What each stream prints is kept to
 * `COMMAND_OUTPUT_LIMIT` characters (its start and its end), never cleaned nor scrubbed here: the
 * caller does both. "Run it myself" of a session (`SessionCommands`) and the checks of a run go
 * through it, so that a command runs the same way wherever Daive runs it.
 */
export class ShellCommands extends Context.Service<
  ShellCommands,
  {
    readonly run: (input: ShellRun) => Effect.Effect<CommandRan>
  }
>()("@daive/core/server/platform/ShellCommands") {
  static readonly layer = Layer.effect(
    ShellCommands,
    Effect.gen(function* () {
      const childEnv = yield* ChildEnv
      const spawner = yield* ChildProcessSpawner.ChildProcessSpawner

      const run = Effect.fn("platform.ShellCommands.run", { kind: "client" })(function* (
        input: ShellRun,
      ) {
        // The process's span: how it ended, never the command, which the person wrote.
        yield* Effect.annotateCurrentSpan({ "process.command": "shell" })
        const outputs = yield* Ref.make<Outputs>({
          stdout: NOTHING_PRINTED,
          stderr: NOTHING_PRINTED,
        })
        const call = shellCallOf(childEnv.base.SHELL, input.command)
        const spawned = yield* spawner
          .spawn(
            ChildProcess.make(call.command, [...call.args], {
              cwd: input.cwd,
              // My own shell rebuilds my environment from my profile; no terminal to draw on.
              env: childEnv.forScript({ ...beyondBase(input.env ?? {}), TERM: "dumb" }),
              extendEnv: false,
              detached: true,
              stdin: "ignore",
              killSignal: "SIGTERM",
              forceKillAfter: KILL_GRACE,
            }),
          )
          .pipe(Effect.result)
        if (spawned._tag === "Failure") {
          // Why, as the system says it: what Claude and I read in stderr.
          const stderr = printedAfter(
            NOTHING_PRINTED,
            spawned.failure.message,
            COMMAND_OUTPUT_LIMIT,
          )
          yield* Effect.annotateCurrentSpan({ "process.end": "NotStarted" })
          return {
            end: { _tag: "NotStarted" },
            outputs: { stdout: NOTHING_PRINTED, stderr },
          } satisfies CommandRan
        }
        const handle = spawned.success

        const read = (stream: typeof handle.stdout, key: keyof Outputs) =>
          stream.pipe(
            Stream.decodeText(),
            Stream.runForEach((chunk) =>
              Ref.update(outputs, (held) => ({
                ...held,
                [key]: printedAfter(held[key], chunk, COMMAND_OUTPUT_LIMIT),
              })).pipe(Effect.andThen(input.onChunk?.(chunk) ?? Effect.void)),
            ),
            Effect.ignore,
            Effect.forkScoped,
          )
        const readers = [yield* read(handle.stdout, "stdout"), yield* read(handle.stderr, "stderr")]
        const onPrinted = input.onPrinted
        if (onPrinted !== undefined) {
          // Handed on again only when it printed something since.
          let last: Outputs | null = null
          yield* Stream.tick(SHOW_EVERY).pipe(
            Stream.runForEach(() =>
              Effect.gen(function* () {
                const now = yield* Ref.get(outputs)
                if (now === last) return
                last = now
                yield* onPrinted(now)
              }),
            ),
            Effect.forkScoped,
          )
        }

        const limit = Duration.fromInputUnsafe(input.limit)
        const exited = handle.exitStatus.pipe(
          Effect.map(
            (status): CommandEnd =>
              status._tag === "Exited"
                ? { _tag: "Exited", code: Number(status.code) }
                : // Killed by someone else than me: as a shell tells it, 128 + the signal.
                  { _tag: "Exited", code: 128 + (signalNumbers[status.signal] ?? 0) },
          ),
          Effect.orElseSucceed((): CommandEnd => ({ _tag: "Exited", code: 1 })),
        )
        const end = yield* Effect.raceAll([
          exited,
          input.stop === undefined
            ? Effect.never
            : Deferred.await(input.stop).pipe(Effect.as<CommandEnd>({ _tag: "Stopped" })),
          Effect.sleep(limit).pipe(
            Effect.as<CommandEnd>({ _tag: "TimedOut", minutes: Duration.toMinutes(limit) }),
          ),
        ])
        if (end._tag !== "Exited") {
          yield* handle
            .kill({ killSignal: "SIGTERM", forceKillAfter: KILL_GRACE })
            .pipe(Effect.ignore)
        }
        // What it left in the background gets the drain grace, then the whole group goes.
        const drained = yield* Fiber.joinAll(readers).pipe(Effect.timeoutOption(DRAIN_GRACE))
        if (Option.isNone(drained)) {
          yield* handle.kill({ killSignal: "SIGKILL" }).pipe(Effect.ignore)
          yield* Fiber.interruptAll(readers)
        }
        yield* Effect.annotateCurrentSpan(
          end._tag === "Exited" ? { "process.exitCode": end.code } : { "process.end": end._tag },
        )
        return { end, outputs: yield* Ref.get(outputs) } satisfies CommandRan
      }, Effect.scoped)

      return ShellCommands.of({ run })
    }),
  )
}
