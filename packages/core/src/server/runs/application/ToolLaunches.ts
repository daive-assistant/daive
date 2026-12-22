import {
  isEnded,
  isListType,
  type LabelledRef,
  type Launchable,
  type LaunchRequest,
  type Run,
  requestsOf,
  type Session,
  subjectKey,
  type Text,
  type Value,
} from "@daive/sdk/contracts"
import type { SessionCall, ToolLaunch, ToolRun } from "@daive/sdk/server"
import { Clock, Context, Effect, Layer, Option, Stream, SubscriptionRef } from "effect"
import { Catalog } from "../../catalog/index.ts"
import { englishReader, LAUNCH_TEXTS, needsEnglish } from "../domain/launchTexts.ts"
import { forMeOf } from "../domain/runRecord.ts"
import {
  fencedForModel,
  OUTPUT_CHARS,
  runForModel,
  workspaceTargetOf,
} from "../domain/sessionRuns.ts"
import { Launcher } from "./Launcher.ts"
import { RunLog } from "./RunLog.ts"
import { RunStore } from "./RunStore.ts"

/** Seconds a run a tool launched may take: without a word, at most, and waiting for the person. */
export const TOOL_RUN_SECONDS = { default: 300, most: 3_600, asking: 3_600 } as const

/** How much of the end of its log the call keeps, in characters. */
const LOG_KEPT = 8_000

type Failed = { readonly message: string }

/** Nothing moves it any more without me: it ended, or it was interrupted. */
const isOver = (run: Run): boolean => isEnded(run.status) || run.status === "interrupted"

/** It asks something of me now, a step as a root (`Run.waitingForMe` is a root's alone). */
const asksMe = (run: Run): boolean =>
  forMeOf({ parent: null, hold: run.hold }, run.status, run.waits, false)

/** Why a run was stopped because its call did not wait longer. */
type Late = "tooLong" | "unanswered"

/**
 * The actions the plugins' tools launch for the session that calls (`SessionCall.launch`): launched
 * by the one `Launcher` (`launchByTool`), followed to their end, and read as Claude may read them.
 * What a run asks me shows on its card, under the call; the call waits for it, without counting that
 * time. A run whose call is over (its time passed, its turn stopped) is stopped: nobody would read
 * its end. Which kinds a plugin's tool may launch is judged by who gives it the call.
 */
export class ToolLaunches extends Context.Service<
  ToolLaunches,
  {
    /** Launches `launch` for the call `call` of the tool `tool` (`<plugin>.<name>`), to its end. */
    readonly launch: (
      call: Pick<SessionCall, "session" | "toolUse" | "markOutside" | "log">,
      tool: string,
      launch: ToolLaunch,
    ) => Effect.Effect<ToolRun, Failed>
  }
>()("@daive/core/server/runs/ToolLaunches") {
  static readonly layer = Layer.effect(
    ToolLaunches,
    Effect.gen(function* () {
      const catalog = yield* Catalog
      const launcher = yield* Launcher
      const store = yield* RunStore
      const runLog = yield* RunLog
      const english = englishReader()
      const failed = (message: Text): Failed => ({ message: english.englishOf(message) })

      /** `value`, a reference or a URL written for a `{ target }` input, as the target it names. */
      const targetNamed = (value: Value) =>
        Effect.gen(function* () {
          if (typeof value !== "string") return value
          const [found] = yield* catalog.parse(value)
          if (found === undefined) {
            return yield* Effect.fail({ message: LAUNCH_TEXTS.unknownTarget(value) })
          }
          return {
            kind: found.ref.kind,
            id: found.ref.id,
            label: found.label,
          } satisfies LabelledRef
        })

      const inputsOf = (launchable: Launchable, given: Readonly<Record<string, Value>>) =>
        Effect.gen(function* () {
          const inputs: Record<string, Value> = { ...given }
          for (const { name, type } of launchable.inputs) {
            const value = inputs[name]
            const scalar = isListType(type) ? type.list : type
            if (value === undefined || typeof scalar !== "object" || !("target" in scalar)) continue
            inputs[name] = Array.isArray(value)
              ? yield* Effect.forEach(value as ReadonlyArray<Value>, targetNamed)
              : yield* targetNamed(value)
          }
          return inputs
        })

      const requestFor = (session: Session, launch: ToolLaunch) =>
        Effect.gen(function* () {
          const key = subjectKey(launch.subject)
          const snapshot = Option.getOrUndefined(yield* Stream.runHead(catalog.snapshot))
          const launchable = snapshot?.launchables.find((one) => subjectKey(one.subject) === key)
          if (launchable === undefined) {
            return yield* Effect.fail({ message: LAUNCH_TEXTS.noAction(key) })
          }
          const target = launch.target ?? workspaceTargetOf(launchable, session)
          const [request] = requestsOf(
            launchable,
            target === null ? [] : [{ ...target, label: target.id }],
            yield* inputsOf(launchable, launch.inputs ?? {}),
            session,
          )
          return request ?? (yield* Effect.fail({ message: LAUNCH_TEXTS.noAction(key) }))
        })

      /**
       * The run `id` once it is over, or why it is waited on no longer: past `seconds` of its own,
       * or `TOOL_RUN_SECONDS.asking` in all waiting for me.
       */
      const ended = (id: string, seconds: number) =>
        Effect.gen(function* () {
          const left = { tooLong: seconds * 1000, unanswered: TOOL_RUN_SECONDS.asking * 1000 }
          while (true) {
            const run = yield* Effect.orDie(store.get(id))
            if (isOver(run)) return null
            const asks = asksMe(run)
            const clock: Late = asks ? "unanswered" : "tooLong"
            if (left[clock] <= 0) return clock
            const since = yield* Clock.currentTimeMillis
            yield* SubscriptionRef.changes(store.runs).pipe(
              Stream.map((runs) => runs.get(id)),
              Stream.filter((now) => now === undefined || isOver(now) || asksMe(now) !== asks),
              Stream.runHead,
              Effect.timeoutOption(left[clock]),
            )
            left[clock] -= (yield* Clock.currentTimeMillis) - since
          }
        })

      /** Stops the run `id`, unless it is over, or already ending by its kind's `cancel`. */
      const stopped = (id: string) =>
        Effect.gen(function* () {
          const run = yield* store.get(id)
          if (!isOver(run) && !run.abandoning) yield* launcher.stop(id)
        }).pipe(Effect.ignore)

      /** What the call reads of the run `run`, over or stopped for being `late`. */
      const read = (run: Run, late: Late | null, seconds: number, log: string): ToolRun => {
        const why =
          late === null
            ? run.error === null
              ? null
              : english.englishOf(run.error)
            : late === "tooLong"
              ? LAUNCH_TEXTS.tooLong(seconds)
              : LAUNCH_TEXTS.unanswered
        const whole = {
          ...runForModel(run, english, OUTPUT_CHARS.read),
          ...(why === null ? {} : { error: why }),
        }
        return {
          run: run.id,
          status:
            run.status === "succeeded" || run.status === "failed" || run.status === "interrupted"
              ? run.status
              : "stopped",
          outputs: run.outputs,
          result: run.result,
          error: why,
          log,
          readOutside: run.readOutside,
          forModel: { ...(run.readOutside ? fencedForModel(whole) : whole) },
        }
      }

      const launchRequest = (
        request: LaunchRequest,
        call: Pick<SessionCall, "session" | "toolUse">,
        tool: string,
      ) =>
        launcher
          .launchByTool(request, {
            session: call.session.id,
            toolUse: call.toolUse ?? null,
            tool,
          })
          .pipe(
            Effect.mapError(
              ({ needs, message }): Failed =>
                needs.length === 0
                  ? failed(message)
                  : { message: needsEnglish(needs, message, english) },
            ),
          )

      return ToolLaunches.of({
        launch: Effect.fn("runs.ToolLaunches.launch")(function* (call, tool, launch) {
          const asked = launch.timeoutSeconds ?? TOOL_RUN_SECONDS.default
          const seconds = Math.max(1, Math.min(TOOL_RUN_SECONDS.most, Math.round(asked)))
          const request = yield* requestFor(call.session, launch)
          // However the call ends, its run does not go on without it.
          return yield* Effect.acquireUseRelease(
            launchRequest(request, call, tool),
            ({ id }) =>
              Effect.gen(function* () {
                const late = yield* ended(id, seconds)
                if (late !== null) yield* stopped(id)
                const run = yield* Effect.orDie(store.get(id))
                if (run.readOutside && call.markOutside !== undefined) yield* call.markOutside
                const log = yield* runLog.tail(id, LOG_KEPT)
                if (log !== "" && call.log !== undefined) yield* call.log(log)
                return read(run, late, seconds, log)
              }),
            ({ id }) => stopped(id),
          )
        }),
      })
    }),
  )
}
