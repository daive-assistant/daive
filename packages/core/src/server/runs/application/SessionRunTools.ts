import { isEnded, type Run, type RunSummary } from "@daive/sdk/contracts"
import { sessionTool } from "@daive/sdk/server"
import { Clock, Effect, Layer, Option, Schema, Stream } from "effect"
import { Catalog } from "../../catalog/index.ts"
import { englishReader, LAUNCH_TEXTS } from "../domain/launchTexts.ts"
import {
  foundActions,
  nextOf,
  runsForModel,
  waitIsOver,
  waitSecondsOf,
} from "../domain/sessionRuns.ts"
import { LinkedSessions } from "../ports/LinkedSessions.ts"
import { Runs } from "./Runs.ts"

/** What `core_find_actions` takes. */
const FindActions = Schema.Struct({
  query: Schema.optionalKey(
    Schema.String.annotate({
      description:
        "Words to look for in the names and descriptions of actions. Leave it out to list them.",
    }),
  ),
})

/** What `core_runs` takes. */
const ReadRuns = Schema.Struct({
  runs: Schema.optionalKey(
    Schema.Array(Schema.String).annotate({
      description:
        "Run ids. Leave it out for the runs of this conversation still working or not yet read.",
    }),
  ),
  wait: Schema.optionalKey(
    Schema.Number.annotate({
      description: "Seconds to wait for them to end, 0 to 90. Default 0: how they are now.",
    }),
  ),
})

/** How many runs of a session a read looks through. */
const SESSION_RUNS_LOOKED_AT = 1000

/**
 * The core's tools of the sessions I opened myself (`isMine`), registered `"mine"` through
 * `LinkedSessions.registerTool` (seen by the model as `mcp__daive__core_…`): `core_find_actions`
 * lists my actions that run apart from the conversation, `core_runs` reads the runs launched from
 * it and waits for them, bounded. Both only read. The launch and the stop come with a later step.
 */
export const SessionRunToolsLive = Layer.effectDiscard(
  Effect.gen(function* () {
    const sessions = yield* LinkedSessions
    const catalog = yield* Catalog
    const runs = yield* Runs
    const english = englishReader()
    /** How long a call has already waited on each run, in memory: `WAIT.perRun` bounds it. */
    const spent = new Map<string, number>()

    const ofSession = (session: string) => runs.changes({ session, limit: SESSION_RUNS_LOOKED_AT })

    /** The runs `ids` among those of `session`, in that order. */
    const picked = (all: ReadonlyArray<RunSummary>, ids: ReadonlyArray<string>) =>
      ids.flatMap((id) => all.filter((run) => run.id === id))

    yield* sessions.registerTool(
      sessionTool({
        name: "find_actions",
        description:
          "Lists the actions the person has in Daive that run apart from this conversation, such as the scripts they wrote. Gives each one's inputs and what it works on. Use it when the person asks to run one of them, or when a task clearly matches an action they already have. Reads only.",
        parameters: FindActions,
        handler: ({ query }) =>
          Effect.gen(function* () {
            const snapshot = yield* Stream.runHead(catalog.snapshot)
            const launchables = Option.isNone(snapshot) ? [] : snapshot.value.launchables
            const found = foundActions(launchables, query, english)
            return found.total === 0 && query === undefined
              ? { ...found, next: LAUNCH_TEXTS.none }
              : found
          }),
      }),
    )

    yield* sessions.registerTool(
      sessionTool({
        name: "runs",
        description:
          'Reads runs launched from this conversation: their state, result and outputs. With "wait", returns as soon as they ended or one needs the person. You are told when a run ends, so call this only when you need a result to go on now.',
        parameters: ReadRuns,
        handler: (args, call) =>
          Effect.gen(function* () {
            const session = call.session.id
            const now = Option.getOrElse(yield* Stream.runHead(ofSession(session)), () => [])
            let ids: ReadonlyArray<string>
            if (args.runs === undefined) {
              ids = now.filter((run) => !isEnded(run.status)).map((run) => run.id)
            } else {
              const unknown = args.runs.find((id) => !now.some((run) => run.id === id))
              if (unknown !== undefined) {
                return yield* Effect.fail({ message: LAUNCH_TEXTS.notYours(unknown) })
              }
              ids = [...new Set(args.runs)]
            }
            const most = Math.max(0, ...ids.map((id) => spent.get(id) ?? 0))
            const seconds = waitSecondsOf(args.wait, 0, most)
            if (seconds > 0 && ids.length > 0 && !waitIsOver(picked(now, ids))) {
              const started = yield* Clock.currentTimeMillis
              // The runs as they change, then read once more at the end: an end between the two is kept.
              yield* ofSession(session).pipe(
                Stream.map((all) => picked(all, ids)),
                Stream.filter(waitIsOver),
                Stream.runHead,
                Effect.timeoutOption(`${seconds} seconds`),
              )
              const waited = (yield* Clock.currentTimeMillis) - started
              for (const id of ids) spent.set(id, (spent.get(id) ?? 0) + waited)
            }
            const read: Array<Run> = []
            for (const id of ids) {
              const run = yield* Effect.option(runs.get(id))
              if (Option.isSome(run)) read.push(run.value)
            }
            if (read.some((run) => run.readOutside) && call.markOutside !== undefined) {
              yield* call.markOutside
            }
            const given = runsForModel(read, english)
            return { runs: given, next: nextOf(given) }
          }),
      }),
    )
  }),
)
