import { QueueRpcs, RunRpcs } from "@daive/sdk/contracts"
import { Effect, Stream } from "effect"
import { Checks } from "../application/Checks.ts"
import { Gate } from "../application/Gate.ts"
import { Launcher } from "../application/Launcher.ts"
import { RunLog } from "../application/RunLog.ts"
import { RunSteps } from "../application/RunSteps.ts"
import { Runs } from "../application/Runs.ts"
import { SessionLaunches } from "../application/SessionLaunches.ts"
import { summaryOf } from "../domain/runRecord.ts"

/** `RunRpcs`: each handler hands over to its service; a launch from the web is the person's. */
export const RunHandlers = RunRpcs.toLayer(
  Effect.gen(function* () {
    const runs = yield* Runs
    const launcher = yield* Launcher
    const log = yield* RunLog
    const steps = yield* RunSteps
    const gate = yield* Gate
    const launches = yield* SessionLaunches
    const checks = yield* Checks
    return RunRpcs.of({
      Launch: ({ request, start, tell }) =>
        Effect.gen(function* () {
          // With `tell`, my launch from a session's composer: the session is owed its end.
          const run =
            tell === undefined
              ? yield* launcher.launch(request, { _tag: "Me" })
              : yield* launches.launchMine(request, tell)
          if (start === undefined || start._tag === "InTurn") return { run: summaryOf(run) }
          // A start it cannot take leaves it in its turn; the run is sent back as it is now.
          yield* Effect.ignore(gate.setStart(run.id, start))
          return { run: summaryOf(yield* Effect.orElseSucceed(runs.get(run.id), () => run)) }
        }),
      AnswerLaunch: ({ session, card, answer }) =>
        Effect.map(launches.answer(session, card, answer), (launched) => ({
          runs: launched.map(summaryOf),
        })),
      WatchRuns: (filter) => runs.changes(filter),
      WatchRun: ({ id }) => runs.watch(id),
      WatchRunSteps: ({ run }) => Stream.unwrap(Effect.as(runs.get(run), steps.watch(run))),
      ReadRunStep: ({ run, key }) => Effect.andThen(runs.get(run), steps.read(run, key)),
      WatchWouldDos: ({ run }) => runs.wouldDos(run),
      WatchRunLog: ({ id, from }) => Stream.unwrap(Effect.as(runs.get(id), log.watch(id, from))),
      WatchRunChecks: ({ run }) => checks.watch(run),
      ReadCheckFreshness: ({ run }) => checks.freshness(run),
      TryCommand: (input) => checks.tryCommand(input),
      StopRun: ({ id }) => launcher.stop(id),
      PauseRun: ({ id }) => launcher.pause(id),
      AbandonRun: ({ id }) => launcher.abandon(id),
      ResumeRun: ({ id }) => launcher.resume(id),
      AnswerWait: ({ run, wait, answer }) => launcher.answerWait(run, wait, answer),
      DismissRun: ({ id }) => runs.dismiss(id),
      ListRanHere: ({ target }) => runs.ranHere(target),
      WatchSessionTargets: ({ session }) => runs.sessionTargets(session),
    })
  }),
)

/** `QueueRpcs`: each hands over to the queue's `Gate`. */
export const QueueHandlers = QueueRpcs.toLayer(
  Effect.gen(function* () {
    const gate = yield* Gate
    const launcher = yield* Launcher
    return QueueRpcs.of({
      WatchQueue: () => gate.view,
      MoveRuns: ({ ids, to }) => gate.move(ids, to),
      SetRunStart: ({ id, start }) => gate.setStart(id, start),
      ApproveRuns: ({ runs }) => Effect.map(gate.approve(runs), (changed) => ({ changed })),
      /** A batch of mine; `start`, how each of its runs leaves the queue, as `Launch` takes it. */
      LaunchMany: ({ requests, start }) =>
        Effect.gen(function* () {
          const made = yield* launcher.launchMany(requests)
          if (start._tag !== "InTurn") {
            for (const id of made.launched) yield* Effect.ignore(gate.setStart(id, start))
          }
          return made
        }),
    })
  }),
)
