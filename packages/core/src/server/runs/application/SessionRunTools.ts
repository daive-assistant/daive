import { admit, isEnded, type Run, type RunSummary } from "@daive/sdk/contracts"
import { type SessionCall, sessionTool } from "@daive/sdk/server"
import { Clock, Effect, Layer, Option, Schema, Stream } from "effect"
import { Catalog } from "../../catalog/index.ts"
import { englishReader, LAUNCH_TEXTS } from "../domain/launchTexts.ts"
import {
  foundActions,
  nextOf,
  runsForModel,
  WAIT,
  waitIsOver,
  waitSecondsOf,
} from "../domain/sessionRuns.ts"
import { type LaunchTool, LinkedSessions } from "../ports/LinkedSessions.ts"
import { Gate } from "./Gate.ts"
import { Launcher } from "./Launcher.ts"
import { RunStore } from "./RunStore.ts"
import { Runs } from "./Runs.ts"
import { SessionLaunches } from "./SessionLaunches.ts"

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

/** What `core_launch` takes. */
const LaunchAction = Schema.Struct({
  action: Schema.String.annotate({
    description: "The action as core_find_actions names it, e.g. script:summarize.",
  }),
  targets: Schema.optionalKey(
    Schema.Array(Schema.String).annotate({
      description:
        "References or URLs of what it works on, e.g. team/api!42. Several start one run each, 12 at most.",
    }),
  ),
  inputs: Schema.optionalKey(
    Schema.Record(Schema.String, Schema.Json).annotate({ description: "Its inputs by name." }),
  ),
  why: Schema.String.annotate({
    description: "One short sentence for the person: why launch this now.",
  }),
  wait: Schema.optionalKey(
    Schema.Number.annotate({
      description: "Seconds to wait for the end once launched, 0 to 90. Default 30.",
    }),
  ),
})

/** What `core_stop_run` takes. */
const StopRunArgs = Schema.Struct({
  run: Schema.String.annotate({
    description: "The id of a run you launched from this conversation.",
  }),
})

/** How many runs of a session a read looks through. */
const SESSION_RUNS_LOOKED_AT = 1000

/**
 * The core's tools of the sessions I opened myself (`isMine`), registered `"mine"` through
 * `LinkedSessions.registerTool` (seen by the model as `mcp__daive__core_…`): `core_find_actions`
 * lists my actions that run apart from the conversation, `core_runs` reads the runs launched from
 * it and waits for them, bounded; `core_launch` asks me with its draft (`SessionLaunches`), then
 * waits for what my yes launched, bounded; `core_stop_run` stops a run Claude launched from it. A
 * run's end read in an answer is told (`Run.tell`).
 */
export const SessionRunToolsLive = Layer.effectDiscard(
  Effect.gen(function* () {
    const sessions = yield* LinkedSessions
    const catalog = yield* Catalog
    const runs = yield* Runs
    const store = yield* RunStore
    const launcher = yield* Launcher
    const launches = yield* SessionLaunches
    const gate = yield* Gate
    const english = englishReader()
    /** How long a call has already waited on each run, in memory: `WAIT.perRun` bounds it. */
    const spent = new Map<string, number>()

    const ofSession = (session: string) => runs.changes({ session, limit: SESSION_RUNS_LOOKED_AT })

    /** Why each queued run waits now, as the queue's gate says it (its quota, its pause…). */
    const heldNow = Effect.gen(function* () {
      const view = yield* Stream.runHead(gate.view)
      if (Option.isNone(view)) return undefined
      return admit(view.value.state, yield* Clock.currentTimeMillis).held
    })

    /** The runs `ids` among those of `session`, in that order. */
    const picked = (all: ReadonlyArray<RunSummary>, ids: ReadonlyArray<string>) =>
      ids.flatMap((id) => all.filter((run) => run.id === id))

    /**
     * The runs `ids` of `session` once the wait is over or `seconds` passed (the most a run may
     * still be waited on), as Claude reads them: an end read here is told (`tell: "told"`), and a
     * run that read outside text marks the session.
     */
    const waitAndRead = (
      session: string,
      ids: ReadonlyArray<string>,
      asked: number | undefined,
      fallback: number,
      call: { readonly markOutside?: Effect.Effect<void> | undefined },
    ) =>
      Effect.gen(function* () {
        const now = Option.getOrElse(yield* Stream.runHead(ofSession(session)), () => [])
        const most = Math.max(0, ...ids.map((id) => spent.get(id) ?? 0))
        const seconds = waitSecondsOf(asked, fallback, most)
        if (seconds > 0 && ids.length > 0 && !waitIsOver(picked(now, ids), yield* heldNow)) {
          const started = yield* Clock.currentTimeMillis
          // The runs and the queue as they change, then read once more at the end: an end
          // between the two is kept.
          yield* Stream.zipLatest(ofSession(session), gate.view).pipe(
            Stream.mapEffect(([all, view]) =>
              Effect.map(Clock.currentTimeMillis, (at) =>
                waitIsOver(picked(all, ids), admit(view.state, at).held),
              ),
            ),
            Stream.filter((over) => over),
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
        const given = runsForModel(read, english, yield* heldNow)
        // Claude read these ends: nothing more is owed for them.
        for (const run of read) {
          if (isEnded(run.status) && run.tell !== null && run.tell !== "told") {
            yield* Effect.ignore(
              store.update(run.id, (current) =>
                isEnded(current.status) ? { ...current, tell: "told" } : current,
              ),
            )
          }
        }
        return { runs: given, next: nextOf(given) }
      })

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
            let ids: ReadonlyArray<string>
            if (args.runs === undefined) {
              const now = Option.getOrElse(yield* Stream.runHead(ofSession(session)), () => [])
              // Still working, or ended and not read yet: an end owed is given here too.
              ids = now
                .filter(
                  (run) => !isEnded(run.status) || run.tell === "wake" || run.tell === "next",
                )
                .map((run) => run.id)
            } else {
              const now = Option.getOrElse(yield* Stream.runHead(ofSession(session)), () => [])
              const unknown = args.runs.find((id) => !now.some((run) => run.id === id))
              if (unknown !== undefined) {
                return yield* Effect.fail({ message: LAUNCH_TEXTS.notYours(unknown) })
              }
              ids = [...new Set(args.runs)]
            }
            return yield* waitAndRead(session, ids, args.wait, 0, call)
          }),
      }),
    )

    const launchTool = {
      ...sessionTool({
        name: "launch",
        description:
          'Launches an action of the person\'s in Daive, as a run of its own with its own conversation or process. The person sees your draft first and may correct it: read "changed" and "note" in the answer and go on with what they chose. If the run is still working when this returns, finish your answer: its result comes to you as a message. Do not wait in a loop. Do not launch an action for work you can do here, unless the person asked for it.',
        parameters: LaunchAction,
        // Runs once my yes launched: what it launched, waited on.
        handler: (args, call) =>
          Effect.gen(function* () {
            const card = call.toolUse
            const launched = card === undefined ? undefined : yield* launches.taken(card)
            if (launched === undefined) {
              return yield* Effect.fail({ message: LAUNCH_TEXTS.parked })
            }
            const read = yield* waitAndRead(
              call.session.id,
              launched.runs.map((run) => run.id),
              args.wait,
              WAIT.default,
              call,
            )
            return {
              changed: launched.changed,
              ...(launched.note === undefined ? {} : { note: launched.note }),
              ...read,
            }
          }),
      }),
      draft: (args: typeof LaunchAction.Type, call: SessionCall) =>
        launches.draftOf(args, call.session),
      unlaunched: { parked: LAUNCH_TEXTS.parked, declined: LAUNCH_TEXTS.declined },
    } satisfies LaunchTool<typeof LaunchAction.fields>
    // biome-ignore lint/suspicious/noExplicitAny: the registry holds tools of any parameters
    yield* sessions.registerTool(launchTool as LaunchTool<any>)

    yield* sessions.registerTool(
      sessionTool({
        name: "stop_run",
        description:
          "Stops a run you launched from this conversation, for good. Use it when the person asks, or when its result is no longer needed.",
        parameters: StopRunArgs,
        handler: ({ run: id }, call) =>
          Effect.gen(function* () {
            const found = Option.getOrUndefined(yield* Effect.option(runs.get(id)))
            const by = found?.launchedBy
            if (found === undefined || by?._tag !== "Session" || by.session !== call.session.id) {
              return yield* Effect.fail({ message: LAUNCH_TEXTS.notYours(id) })
            }
            if (by.by === "me") return yield* Effect.fail({ message: LAUNCH_TEXTS.mine(id) })
            if (!isEnded(found.status)) {
              yield* launcher
                .stop(id)
                .pipe(
                  Effect.mapError((refused) => ({ message: english.englishOf(refused.message) })),
                )
            }
            return yield* waitAndRead(call.session.id, [id], 0, 0, call)
          }),
      }),
    )
  }),
)
