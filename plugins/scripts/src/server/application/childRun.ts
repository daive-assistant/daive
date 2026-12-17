import { Redactor } from "@daive/sdk/server"
import { Duration, Effect, Fiber, Option, type Redacted, Ref, Stream } from "effect"
import { ChildProcess, ChildProcessSpawner } from "effect/process"
import { SCRIPT_LIMITS } from "../../shared/script.ts"
import { keepTail, linesOf, splitLines } from "../domain/log.ts"

/** How often a pausable deadline looks whether a call waits. */
const DEADLINE_STEP_MS = 100

/**
 * A deadline of `totalMs` that does not count the time `pause` holds: a script's timeout leaves
 * out the time its calls to Daive take (a confirmation waiting for me, a child run, an `ask`).
 */
export const pausableDeadline = (totalMs: number) =>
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
      while (left > 0) {
        const step = Math.min(left, DEADLINE_STEP_MS)
        yield* Effect.sleep(Duration.millis(step))
        if ((yield* Ref.get(waiting)) === 0) left -= step
      }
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
  /** Completes when its time is up: then it is stopped. */
  readonly deadline: Effect.Effect<void>
}

/** How a process of a script ended. */
export type ChildEnd =
  | { readonly _tag: "TimedOut" }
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
    const pending = yield* Ref.make("")
    const send = (last: boolean) =>
      Effect.gen(function* () {
        const taken = yield* Ref.modify(pending, (held) => {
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
        Ref.update(pending, (held) => keepTail(held + chunk, run.logBytes)),
      ),
      Effect.ignore,
      Effect.forkScoped,
    )
    const ticker = yield* Stream.tick(LOG_EVERY).pipe(
      Stream.runForEach(() => send(false)),
      Effect.forkScoped,
    )

    const status = yield* Effect.raceFirst(
      Effect.map(handle.exitStatus, Option.some),
      Effect.as(run.deadline, Option.none()),
    )
    if (Option.isNone(status)) {
      yield* handle
        .kill({ killSignal: "SIGTERM", forceKillAfter: Duration.millis(SCRIPT_LIMITS.killGraceMs) })
        .pipe(Effect.ignore)
      yield* Fiber.join(reader).pipe(
        Effect.timeoutOption(Duration.millis(SCRIPT_LIMITS.drainGraceMs)),
      )
      yield* Fiber.interrupt(ticker)
      yield* send(true)
      const end: ChildEnd = { _tag: "TimedOut" }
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
    const exit = status.value
    const end: ChildEnd =
      exit._tag === "Signaled"
        ? { _tag: "Signaled", signal: exit.signal }
        : { _tag: "Exited", code: exit.code }
    return end
  })
