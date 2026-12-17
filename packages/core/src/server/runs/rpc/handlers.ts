import { RunRpcs } from "@daive/sdk/contracts"
import { Effect, Stream } from "effect"
import { Launcher } from "../application/Launcher.ts"
import { RunLog } from "../application/RunLog.ts"
import { Runs } from "../application/Runs.ts"
import { summaryOf } from "../domain/runRecord.ts"

/** `RunRpcs`: each handler hands over to its service; a launch from the web is the person's. */
export const RunHandlers = RunRpcs.toLayer(
  Effect.gen(function* () {
    const runs = yield* Runs
    const launcher = yield* Launcher
    const log = yield* RunLog
    return RunRpcs.of({
      Launch: ({ request }) =>
        Effect.map(launcher.launch(request, { _tag: "Me" }), (run) => ({ run: summaryOf(run) })),
      WatchRuns: (filter) => runs.changes(filter),
      WatchRun: ({ id }) => runs.watch(id),
      WatchRunLog: ({ id, from }) => Stream.unwrap(Effect.as(runs.get(id), log.watch(id, from))),
      StopRun: ({ id }) => launcher.stop(id),
      PauseRun: ({ id }) => launcher.pause(id),
      AbandonRun: ({ id }) => launcher.abandon(id),
      ResumeRun: ({ id }) => launcher.resume(id),
      AnswerWait: ({ run, wait, allow }) => launcher.answerWait(run, wait, allow),
      DismissRun: ({ id }) => runs.dismiss(id),
      ListRanHere: ({ target }) => runs.ranHere(target),
      WatchSessionTargets: ({ session }) => runs.sessionTargets(session),
    })
  }),
)
