import {
  type CheckAttempt,
  type CheckEnd,
  type CheckRound,
  type CheckSpec,
  type Checks as ChecksSpec,
  type CommandEnd,
  checkSecondsOf,
  type Refused,
  type Run,
  type RunChecks,
  type RunChecksEvent,
  stateOfRound,
  withRound,
} from "@daive/sdk/contracts"
import { Clock, Context, Duration, Effect, Layer, PubSub, Stream } from "effect"
import { type Outputs, printedText, Redactor, ShellCommands } from "../../platform/index.ts"
import { CheckFiles } from "./CheckFiles.ts"
import { RunLog } from "./RunLog.ts"
import { RunStore } from "./RunStore.ts"

/** How long the reason of a command that did not start may be, in characters. */
const REASON_AT_MOST = 300

/** How a command of a check ended, as a check keeps it: its timeout in seconds. */
const checkEndOf = (end: CommandEnd, spec: CheckSpec, stderr: string): CheckEnd => {
  switch (end._tag) {
    case "Exited":
      return { _tag: "Exited", code: end.code }
    case "NotStarted":
      return { _tag: "NotStarted", reason: stderr.trim().slice(0, REASON_AT_MOST) }
    // A check is stopped by its timeout alone; a stop is the run's, which interrupts it.
    case "TimedOut":
    case "Stopped":
      return { _tag: "TimedOut", seconds: checkSecondsOf(spec) }
  }
}

/** The line a command leaves in the run's log: how it ended, never what it printed. */
const lineOf = (name: string, end: CheckEnd, durationMs: number): string => {
  const seconds = Math.round(durationMs / 1000)
  switch (end._tag) {
    case "Exited":
      return `check ${name}: exit ${end.code} after ${seconds} s`
    case "TimedOut":
      return `check ${name}: stopped after ${end.seconds} s`
    case "NotStarted":
      return `check ${name}: could not start`
  }
}

/** A change of what the checks of a run show: kept, or printed by the command under way. */
interface Told {
  readonly run: string
  readonly event: RunChecksEvent
}

/**
 * The checks of runs: a round runs every command of a run's checks in series, in its folder, in my
 * own shell (`ShellCommands`), each to its timeout; what each printed is cleaned (`printedText`),
 * then scrubbed of the vault's values and the known shapes of tokens (`Redactor.scrubber`), and
 * kept in the run's checks file (`CheckFiles`) once the round ended. The run's `Checked.current`
 * names the command under way; each command leaves one line in the run's log (`RunLog.note`), how
 * it ended, never its output: a line with no room left is missing, the command counts all the
 * same. What the command under way prints lives in memory alone, told four times a second at most.
 * Interrupted (Stop, Pause), the command's process group is stopped with it.
 */
export class Checks extends Context.Service<
  Checks,
  {
    /** One round of `checks` on `run`, kept: what it said. */
    readonly round: (run: Run, checks: ChecksSpec) => Effect.Effect<CheckRound>
    /**
     * Keeps what the one repair of `run` is (`RunChecks.repair`), changed by `f` from what is kept
     * (`null` before it was asked), and tells it.
     */
    readonly noteRepair: (
      run: string,
      f: (repair: RunChecks["repair"]) => RunChecks["repair"],
    ) => Effect.Effect<void>
    /** What the checks of `run` kept; `null` before their first round. */
    readonly kept: (run: string) => Effect.Effect<RunChecks | null>
    /** What the checks of `run` kept, then each change; what the command under way prints. */
    readonly watch: (run: string) => Stream.Stream<RunChecksEvent, Refused>
  }
>()("@daive/core/server/runs/Checks") {
  static readonly layer = Layer.effect(
    Checks,
    Effect.gen(function* () {
      const shell = yield* ShellCommands
      const store = yield* RunStore
      const log = yield* RunLog
      const files = yield* CheckFiles
      const redactor = yield* Redactor
      const told = yield* PubSub.unbounded<Told>()
      /** What the command under way of each run printed so far, by run. */
      const live = new Map<string, Extract<RunChecksEvent, { readonly _tag: "Live" }>>()

      /** Names the command under way of the run `id` (`null`: none), when it is being checked. */
      const current = (id: string, now: { readonly name: string; readonly since: number } | null) =>
        Effect.ignore(
          store.update(id, (run, at) =>
            run.checked === null
              ? run
              : { ...run, checked: { ...run.checked, current: now }, updatedAt: at },
          ),
        )

      /** Runs the command `spec` of the run `run`: how it ended and what it printed, scrubbed. */
      const attempt = (run: Run, spec: CheckSpec) =>
        Effect.gen(function* () {
          const since = yield* Clock.currentTimeMillis
          yield* current(run.id, { name: spec.name, since })
          const shown = (outputs: Outputs) =>
            Effect.map(redactor.scrubber, (scrub) => ({
              stdout: scrub(printedText(outputs.stdout)),
              stderr: scrub(printedText(outputs.stderr)),
            }))
          const printing = (outputs: Outputs) =>
            Effect.gen(function* () {
              const event = { _tag: "Live" as const, name: spec.name, ...(yield* shown(outputs)) }
              live.set(run.id, event)
              yield* PubSub.publish(told, { run: run.id, event })
            })
          const ran = yield* shell
            .run({
              cwd: run.placement.path,
              command: spec.run,
              limit: Duration.seconds(checkSecondsOf(spec)),
              onPrinted: printing,
            })
            .pipe(Effect.ensuring(Effect.sync(() => live.delete(run.id))))
          const durationMs = (yield* Clock.currentTimeMillis) - since
          const printed = yield* shown(ran.outputs)
          const end = checkEndOf(ran.end, spec, printed.stderr)
          yield* log.note(run.id, lineOf(spec.name, end, durationMs))
          return {
            name: spec.name,
            run: yield* redactor.scrub(spec.run),
            end,
            durationMs,
            stdout: printed.stdout,
            stderr: printed.stderr,
            second: null,
          } satisfies CheckAttempt
        })

      const round = Effect.fn("runs.Checks.round")(function* (run: Run, checks: ChecksSpec) {
        yield* Effect.annotateCurrentSpan({ run: run.id, "checks.count": checks.commands.length })
        const at = yield* Clock.currentTimeMillis
        const n = ((yield* files.read(run.id))?.rounds.at(-1)?.n ?? 0) + 1
        const attempts: Array<CheckAttempt> = []
        for (const spec of checks.commands) attempts.push(yield* attempt(run, spec))
        yield* current(run.id, null)
        const kept: CheckRound = {
          n,
          at,
          state: stateOfRound(attempts, null, null),
          attempts,
          before: null,
          after: null,
          moved: [],
          partial: false,
        }
        const checksNow = yield* files.update(run.id, (held) => withRound(held, kept))
        yield* PubSub.publish(told, { run: run.id, event: { _tag: "Kept", checks: checksNow } })
        yield* Effect.annotateCurrentSpan({ "checks.state": kept.state })
        return kept
      })

      const noteRepair = Effect.fn("runs.Checks.noteRepair")(function* (
        id: string,
        f: (repair: RunChecks["repair"]) => RunChecks["repair"],
      ) {
        const checksNow = yield* files.update(id, (held) => ({ ...held, repair: f(held.repair) }))
        yield* PubSub.publish(told, { run: id, event: { _tag: "Kept", checks: checksNow } })
      })

      const watch = (id: string): Stream.Stream<RunChecksEvent, Refused> =>
        Stream.unwrap(
          Effect.gen(function* () {
            yield* store.get(id)
            const changes = yield* PubSub.subscribe(told)
            const kept = yield* files.read(id)
            const printing = live.get(id)
            const first: ReadonlyArray<RunChecksEvent> = [
              { _tag: "Kept", checks: kept },
              ...(printing === undefined ? [] : [printing]),
            ]
            return Stream.concat(
              Stream.fromIterable(first),
              Stream.fromSubscription(changes).pipe(
                Stream.filter((one) => one.run === id),
                Stream.map((one) => one.event),
              ),
            )
          }),
        )

      const kept = Effect.fn("runs.Checks.kept")(function* (id: string) {
        return yield* files.read(id)
      })

      return Checks.of({ round, kept, noteRepair, watch })
    }),
  )
}
