import { Redactor } from "@daive/sdk/server"
import {
  Duration,
  Effect,
  Fiber,
  Option,
  type Redacted,
  Ref,
  Stream,
  SynchronizedRef,
} from "effect"
import { ChildProcess, ChildProcessSpawner } from "effect/process"
import { SCRIPT_LIMITS } from "../../shared/script.ts"
import { keepTail, linesOf, splitLines } from "../domain/log.ts"

/** How often a pausable deadline looks whether a call waits. */
const DEADLINE_STEP_MS = 100

/** Which time ran out: the timeout, or the wall-clock ceiling no call pauses. */
export type DeadlineReached = "timeout" | "ceiling"

/**
 * A deadline of `totalMs` that does not count the time `pause` holds: a script's timeout leaves
 * out the time its calls to Daive take (a confirmation waiting for me, a child run, an `ask`).
 * `ceilingMs` is counted by the wall clock and never paused: a call held without being awaited
 * cannot keep the script running past it.
 */
export const pausableDeadline = (totalMs: number, ceilingMs: number) =>
  Effect.gen(function* () {
    const waiting = yield* Ref.make(0)
    const pause = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
      Effect.acquireUseRelease(
        Ref.update(waiting, (n) => n + 1),
        () => effect,
        () => Ref.update(waiting, (n) => n - 1),
      )
    const deadline = Effect.gen(function* () {
      let left = totalMs
      let wall = ceilingMs
      while (left > 0) {
        if (wall <= 0) return "ceiling" as DeadlineReached
        const step = Math.min(left, wall, DEADLINE_STEP_MS)
        yield* Effect.sleep(Duration.millis(step))
        wall -= step
        if ((yield* Ref.get(waiting)) === 0) left -= step
      }
      return "timeout" as DeadlineReached
    })
    return { pause, deadline }
  })

/** How often the log goes out. */
const LOG_EVERY = "100 millis"

/** One process of a script. */
export interface ChildRun {
  readonly command: string
  readonly args: ReadonlyArray<string>
  readonly cwd: string
  /** Its whole environment, built by `ChildEnv` (never `process.env`). */
  readonly childEnv: Readonly<Record<string, string | Redacted.Redacted<string>>>
  /** Each whole line of stdout and stderr, merged and scrubbed, every 100 ms at most. */
  readonly onLog: (line: string) => Effect.Effect<void>
  /** The most of its log held between two sends: its end. */
  readonly logBytes: number
  /** Completes when its time is up, with which time: then it is stopped. */
  readonly deadline: Effect.Effect<DeadlineReached>
}

/** How a process of a script ended. */
export type ChildEnd =
  | { readonly _tag: "TimedOut"; readonly reached: DeadlineReached }
  | { readonly _tag: "Exited"; readonly code: number }
  | { readonly _tag: "Signaled"; readonly signal: string }

/**
 * Runs one process the way scripts run: it leads its own group (detached), stdin is `/dev/null`,
 * its environment is `ChildEnv`'s alone (`extendEnv: false`), its log is read as it comes, capped,
 * and sent every 100 ms by whole lines, each block scrubbed. When the main process exits, the
 * pipes get `drainGraceMs`, then the group gets SIGKILL: a child left in the background does not
 * hold it. When `deadline` completes, the group gets SIGTERM, then SIGKILL after `killGraceMs`.
 * Closing the scope (Stop, an interruption) does the same. The one place a script's process starts.
 */
export const runChild = (run: ChildRun) =>
  Effect.gen(function* () {
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
    const redactor = yield* Redactor
    const handle = yield* spawner.spawn(
      ChildProcess.make(run.command, [...run.args], {
        cwd: run.cwd,
        env: { ...run.childEnv },
        extendEnv: false,
        detached: true,
        stdin: "ignore",
        killSignal: "SIGTERM",
        forceKillAfter: Duration.millis(SCRIPT_LIMITS.killGraceMs),
      }),
    )
    yield* Effect.annotateCurrentSpan({ "process.pid": handle.pid })

    // The log: read as it comes, sent every 100 ms by whole lines, never more than the cap held.
    const pending = yield* SynchronizedRef.make("")
    const send = (last: boolean) =>
      Effect.gen(function* () {
        const taken = yield* SynchronizedRef.modify(pending, (held) => {
          const { send, keep } = splitLines(held, last)
          return [send, keep] as const
        })
        if (taken === "") return
        const scrubbed = yield* redactor.scrub(taken)
        yield* Effect.forEach(linesOf(scrubbed), run.onLog, { discard: true })
      }).pipe(
        // A block taken is a block sent: stopping the ticker waits for the send it is in.
        Effect.uninterruptible,
      )
    const reader = yield* handle.all.pipe(
      Stream.decodeText(),
      Stream.runForEach((chunk) =>
        SynchronizedRef.updateEffect(pending, (held) => {
          const all = held + chunk
          // Past the cap, what is held is scrubbed before its start is cut: a cut never leaves
          // the end of a vault value the redactor no longer knows.
          return all.length <= run.logBytes
            ? Effect.succeed(all)
            : Effect.map(redactor.scrub(all), (clean) => keepTail(clean, run.logBytes))
        }),
      ),
      Effect.ignore,
      Effect.forkScoped,
    )
    const ticker = yield* Stream.tick(LOG_EVERY).pipe(
      Stream.runForEach(() => send(false)),
      Effect.forkScoped,
    )

    const status = yield* Effect.raceFirst(
      Effect.map(handle.exitStatus, (exit) => ({ _tag: "Exited" as const, exit })),
      Effect.map(run.deadline, (reached) => ({ _tag: "Reached" as const, reached })),
    )
    if (status._tag === "Reached") {
      yield* handle
        .kill({ killSignal: "SIGTERM", forceKillAfter: Duration.millis(SCRIPT_LIMITS.killGraceMs) })
        .pipe(Effect.ignore)
      yield* Fiber.join(reader).pipe(
        Effect.timeoutOption(Duration.millis(SCRIPT_LIMITS.drainGraceMs)),
      )
      yield* Fiber.interrupt(ticker)
      yield* send(true)
      const end: ChildEnd = { _tag: "TimedOut", reached: status.reached }
      return end
    }

    // The main process is gone: what it left in the background has the drain grace.
    const drained = yield* Fiber.join(reader).pipe(
      Effect.timeoutOption(Duration.millis(SCRIPT_LIMITS.drainGraceMs)),
    )
    if (Option.isNone(drained)) {
      yield* handle.kill({ killSignal: "SIGKILL" }).pipe(Effect.ignore)
      yield* Fiber.interrupt(reader)
    }
    // The last send alone: no tick may send a later block before it.
    yield* Fiber.interrupt(ticker)
    yield* send(true)
    const exit = status.exit
    const end: ChildEnd =
      exit._tag === "Signaled"
        ? { _tag: "Signaled", signal: exit.signal }
        : { _tag: "Exited", code: exit.code }
    return end
  })
