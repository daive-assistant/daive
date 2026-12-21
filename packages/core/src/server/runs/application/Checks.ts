import {
  type CheckAttempt,
  type CheckEnd,
  type CheckFreshness,
  type CheckRound,
  type CheckSpec,
  ChecksMessages,
  type Checks as ChecksSpec,
  type CommandEnd,
  checkSecondsOf,
  filesNamed,
  type Refused,
  type Run,
  type RunChecks,
  type RunChecksEvent,
  type Snapshot,
  stateOfRound,
  withRound,
} from "@daive/sdk/contracts"
import { Clock, Context, Duration, Effect, FileSystem, Layer, PubSub, Stream } from "effect"
import { type Outputs, printedText, Redactor, ShellCommands } from "../../platform/index.ts"
import { GitReads, GitSnapshots } from "../../workspaces/index.ts"
import { checkStampKey, secondTryWorth } from "../domain/checkStamps.ts"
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

/** One try of a command: how it ended, how long it took, what it printed (scrubbed). */
type Tried = Omit<CheckAttempt, "name" | "run" | "second">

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
 *
 * Around each command, it takes a stamp of the folder's checkout (`GitSnapshots`, key
 * `check-<run>`, in Daive's own store: nothing is written in the repository). The stamps tell the
 * files that moved while the round ran (`unsettled`), allow a failed command its second try on the
 * same files at once (`flaky` when it then passes), and tell what the one repair changed, from
 * the stamp after the round that failed to the one before the next. A stamp that fails or takes
 * too long is `null`: the round goes on without it, never failing the run.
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
    /**
     * Whether the folder of `run` still holds the files its last round saw: a stamp now against
     * the one taken after that round. Refused for a run it does not know.
     */
    readonly freshness: (run: string) => Effect.Effect<CheckFreshness, Refused>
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
      const snapshots = yield* GitSnapshots
      const git = yield* GitReads
      const fs = yield* FileSystem.FileSystem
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

      /** The top of the checkout the run `run` works in; `null` when it is in none. */
      const rootOf = (run: Run) =>
        git.root(run.placement.path).pipe(Effect.orElseSucceed(() => null))

      /** A stamp of the checkout `root` now, for the run `id`; `null` when none could be taken. */
      const stamp = (root: string | null, id: string) =>
        root === null
          ? Effect.succeed(null)
          : snapshots.take(root, checkStampKey(id)).pipe(
              Effect.map((snapshot): Snapshot | null => snapshot),
              Effect.catchCause((cause) =>
                Effect.as(
                  Effect.logWarning("A stamp of a run's checkout was not taken", cause),
                  null,
                ),
              ),
            )

      /** Runs the command `spec` of the run `run` once: how it ended and what it printed, scrubbed. */
      const tryOnce = (run: Run, spec: CheckSpec, again: boolean) =>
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
          const line = lineOf(again ? `${spec.name} (second try)` : spec.name, end, durationMs)
          yield* log.note(run.id, line)
          return { end, durationMs, stdout: printed.stdout, stderr: printed.stderr } satisfies Tried
        })

      const round = Effect.fn("runs.Checks.round")(function* (run: Run, checks: ChecksSpec) {
        yield* Effect.annotateCurrentSpan({ run: run.id, "checks.count": checks.commands.length })
        const at = yield* Clock.currentTimeMillis
        const held = yield* files.read(run.id)
        const n = (held?.rounds.at(-1)?.n ?? 0) + 1
        const root = yield* rootOf(run)
        const before = yield* stamp(root, run.id)
        const attempts: Array<CheckAttempt> = []
        // The stamp before the command under way: a second try needs the same files.
        let last = before
        let partial = (before?.skipped ?? 0) > 0
        for (const spec of checks.commands) {
          const first = yield* tryOnce(run, spec, false)
          let now = yield* stamp(root, run.id)
          let second: Tried | null = null
          if (
            secondTryWorth(first.end) &&
            last !== null &&
            now !== null &&
            last.tree === now.tree
          ) {
            second = yield* tryOnce(run, spec, true)
            now = yield* stamp(root, run.id)
          }
          partial ||= (now?.skipped ?? 0) > 0
          attempts.push({ name: spec.name, run: yield* redactor.scrub(spec.run), ...first, second })
          last = now
        }
        yield* current(run.id, null)
        // A stamp missing after a command: the round cannot tell what moved.
        const after = attempts.length === 0 ? before : last
        const moved = yield* changedSince(root, run.id, before?.tree ?? null, after)
        // What the one repair changed: from the stamp after the round it followed to this one's first.
        const repair = held?.repair ?? null
        const failedRound = held?.rounds.find((one) => one.n === repair?.afterRound)
        const repairChanged =
          repair !== null && repair.changed === null && repair.afterRound === n - 1
            ? yield* changedSince(root, run.id, failedRound?.after ?? null, before)
            : null
        const kept: CheckRound = {
          n,
          at,
          state: stateOfRound(attempts, before?.tree ?? null, after?.tree ?? null),
          attempts,
          before: before?.tree ?? null,
          after: after?.tree ?? null,
          moved: moved === null ? [] : [...moved.files],
          partial,
        }
        const checksNow = yield* files.update(run.id, (now) => {
          const next = withRound(now, kept)
          return repairChanged === null || next.repair === null
            ? next
            : { ...next, repair: { ...next.repair, changed: repairChanged } }
        })
        yield* PubSub.publish(told, { run: run.id, event: { _tag: "Kept", checks: checksNow } })
        yield* Effect.annotateCurrentSpan({ "checks.state": kept.state })
        return kept
      })

      /** What changed from the tree `from` of the run `id`'s store to the stamp `to`, named. */
      const changedSince = (
        root: string | null,
        id: string,
        from: string | null,
        to: Snapshot | null,
      ) =>
        Effect.gen(function* () {
          if (root === null || from === null || to === null) return null
          if (from === to.tree) return filesNamed([])
          const paths = yield* snapshots
            .changedFiles(root, checkStampKey(id), from, to.tree)
            .pipe(Effect.orElseSucceed(() => null))
          return paths === null ? null : filesNamed(paths)
        })

      const freshness = Effect.fn("runs.Checks.freshness")(function* (id: string) {
        const run = yield* store.get(id)
        const unknown = (reason: "gone" | "notGit" | "tooMany" | "unknown"): CheckFreshness => ({
          _tag: "Unknown",
          reason: ChecksMessages.text(`fresh.${reason}`),
        })
        const last = (yield* files.read(id))?.rounds.at(-1)
        if (!(yield* fs.exists(run.placement.path).pipe(Effect.orElseSucceed(() => false)))) {
          return unknown("gone")
        }
        const root = yield* rootOf(run)
        if (root === null) return unknown("notGit")
        if (last === undefined || last.after === null) return unknown("unknown")
        if (last.partial) return unknown("tooMany")
        const now = yield* stamp(root, id)
        if (now === null) return unknown("unknown")
        if (now.skipped > 0) return unknown("tooMany")
        const since = yield* changedSince(root, id, last.after, now)
        if (since === null) return unknown("unknown")
        return since.files.length === 0
          ? ({ _tag: "Same" } satisfies CheckFreshness)
          : ({
              _tag: "Changed",
              files: [...since.files],
              more: since.more,
            } satisfies CheckFreshness)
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

      return Checks.of({ round, kept, noteRepair, watch, freshness })
    }),
  )
}
