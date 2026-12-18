import { constants } from "node:os"
import {
  COMMAND_MINUTES,
  COMMAND_OUTPUT_LIMIT,
  type CommandEnd,
  commandMessageOf,
  Deny,
  isUnderWay,
  type RanCommand,
  Refused,
  type RunningCommand,
  type Session,
  SessionsMessages,
  type Text,
} from "@daive/sdk/contracts"
import { ChildEnv } from "@daive/sdk/server"
import {
  Clock,
  Context,
  Deferred,
  Duration,
  Effect,
  Fiber,
  FileSystem,
  Layer,
  Option,
  Ref,
  Stream,
  SubscriptionRef,
} from "effect"
import { ChildProcess, ChildProcessSpawner } from "effect/process"
import { Redactor } from "../../platform/index.ts"
import {
  NOTHING_PRINTED,
  type Printed,
  printedAfter,
  printedText,
  shellCallOf,
} from "../domain/commandOutput.ts"
import { SESSION_MODEL_TEXTS } from "../domain/ModelTexts.ts"
import { HeldSessions } from "./HeldSessions.ts"

/** How often what a command printed is shown again while it runs. */
const SHOW_EVERY = Duration.millis(250)
/** How long a command gets to end after SIGTERM, before SIGKILL. */
const KILL_GRACE = Duration.seconds(2)
/** How long what a command left in the background may keep its output open once it exited. */
const DRAIN_GRACE = Duration.seconds(1)

/** What a stream of a command printed so far, both of them. */
interface Outputs {
  readonly stdout: Printed
  readonly stderr: Printed
}

/** How a command ended, and what it printed. */
interface Ended {
  readonly end: CommandEnd
  readonly outputs: Outputs
}

/** How the session stood when a command started: a turn under way, and its last `updatedAt`. */
interface Standing {
  readonly underWay: boolean
  readonly updatedAt: number
}

/** The command of a request of `session` that a person can run instead of Claude: a Bash call's. */
const commandOfRequest = (session: Session, requestId: string): string | null => {
  const request = session.pending.find((one) => one.id === requestId)
  if (request === undefined || request.tool !== "Bash") return null
  const input = request.input
  return typeof input === "object" &&
    input !== null &&
    "command" in input &&
    typeof input.command === "string"
    ? input.command
    : null
}

const refused = (message: Text) => new Refused({ message })

/** The number of each signal, by its name (`SIGTERM` → 15). */
const signalNumbers = constants.signals as Readonly<Record<string, number>>

/**
 * The commands I run myself in a session ("Run it myself"): in my own shell
 * (`domain/commandOutput.ts`), in the session's folder, without a terminal, stdin closed, one at a
 * time per session, stopped by me or after `COMMAND_MINUTES`. What it prints is cleaned, capped
 * and scrubbed, shown as it comes; once it ends, Claude gets it in Claude Code's format for a `!`
 * command: as the answer to the Bash call it asked for, when I ran it from that request's card,
 * else as a message, which Claude answers (as Claude Code does by default for a `!` command).
 */
export class SessionCommands extends Context.Service<
  SessionCommands,
  {
    readonly run: (
      id: string,
      command: string,
      request: string | null,
    ) => Effect.Effect<RunningCommand, Refused>
    readonly stop: (id: string, run: string) => Effect.Effect<void, Refused>
    readonly watch: (id: string) => Stream.Stream<RunningCommand | null, Refused>
    /** The command each session runs now, by session, for the tree. */
    readonly all: SubscriptionRef.SubscriptionRef<ReadonlyMap<string, RunningCommand>>
  }
>()("@daive/core/server/sessions/SessionCommands") {
  static readonly layer = Layer.effect(
    SessionCommands,
    Effect.gen(function* () {
      const sessions = yield* HeldSessions
      const childEnv = yield* ChildEnv
      const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
      const fs = yield* FileSystem.FileSystem
      const redactor = yield* Redactor
      const scope = yield* Effect.scope

      /** The command each session runs, by session. */
      const running = yield* SubscriptionRef.make<ReadonlyMap<string, RunningCommand>>(new Map())
      /** What stops each command under way, by its run. */
      const stops = new Map<string, Deferred.Deferred<void>>()
      /** How the session stood as each command started, by its run. */
      const standings = new Map<string, Standing>()

      /** What `printed` reads as, scrubbed of every known secret. */
      const shown = (printed: Printed) => redactor.scrub(printedText(printed))

      /** Shows what `run` printed so far, if it still runs in `id`. */
      const show = (id: string, run: RunningCommand, outputs: Outputs) =>
        Effect.gen(function* () {
          const stdout = yield* shown(outputs.stdout)
          const stderr = yield* shown(outputs.stderr)
          yield* SubscriptionRef.update(running, (all) =>
            all.get(id)?.run === run.run ? new Map(all).set(id, { ...run, stdout, stderr }) : all,
          )
        })

      /** Stops showing `run` in `id`. */
      const release = (id: string, run: string) =>
        Effect.gen(function* () {
          stops.delete(run)
          standings.delete(run)
          yield* SubscriptionRef.update(running, (all) => {
            if (all.get(id)?.run !== run) return all
            const rest = new Map(all)
            rest.delete(id)
            return rest
          })
        })

      /**
       * Runs `command` in `cwd` until it ends, is stopped or runs too long; shows what it prints as
       * `run` (its command scrubbed).
       */
      const execute = (
        id: string,
        cwd: string,
        run: RunningCommand,
        command: string,
        stop: Deferred.Deferred<void>,
      ) =>
        Effect.gen(function* () {
          const outputs = yield* Ref.make<Outputs>({
            stdout: NOTHING_PRINTED,
            stderr: NOTHING_PRINTED,
          })
          const call = shellCallOf(childEnv.base.SHELL, command)
          const spawned = yield* spawner
            .spawn(
              ChildProcess.make(call.command, [...call.args], {
                cwd,
                // My own shell rebuilds my environment from my profile; no terminal to draw on.
                env: childEnv.forScript({ TERM: "dumb" }),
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
            return {
              end: { _tag: "NotStarted" },
              outputs: { stdout: NOTHING_PRINTED, stderr },
            } satisfies Ended
          }
          const handle = spawned.success

          const read = (stream: typeof handle.stdout, key: keyof Outputs) =>
            stream.pipe(
              Stream.decodeText(),
              Stream.runForEach((chunk) =>
                Ref.update(outputs, (held) => ({
                  ...held,
                  [key]: printedAfter(held[key], chunk, COMMAND_OUTPUT_LIMIT),
                })),
              ),
              Effect.ignore,
              Effect.forkScoped,
            )
          const readers = [
            yield* read(handle.stdout, "stdout"),
            yield* read(handle.stderr, "stderr"),
          ]
          // Shown again only when it printed something since.
          let last: Outputs | null = null
          yield* Stream.tick(SHOW_EVERY).pipe(
            Stream.runForEach(() =>
              Effect.gen(function* () {
                const now = yield* Ref.get(outputs)
                if (now === last) return
                last = now
                yield* show(id, run, now)
              }),
            ),
            Effect.forkScoped,
          )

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
            Deferred.await(stop).pipe(Effect.as<CommandEnd>({ _tag: "Stopped" })),
            Effect.sleep(Duration.minutes(COMMAND_MINUTES)).pipe(
              Effect.as<CommandEnd>({ _tag: "TimedOut", minutes: COMMAND_MINUTES }),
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
          // The process's span: how it ended, never the command, which the person wrote.
          yield* Effect.annotateCurrentSpan(
            end._tag === "Exited" ? { "process.exitCode": end.code } : { "process.end": end._tag },
          )
          return { end, outputs: yield* Ref.get(outputs) } satisfies Ended
        }).pipe(
          Effect.scoped,
          Effect.withSpan("sessions.SessionCommands.process", {
            kind: "client",
            attributes: { "process.command": "shell", session: id },
          }),
        )

      /**
       * Gives Claude what `run` printed: as the answer to its request, if it still waits on it, else
       * as a message. A message waits for the turn under way, so it may reach Claude after an edit
       * the command started before: it says so (`overlapped`) when a turn was under way as the
       * command started or since (`updatedAt` moves only at a turn's start or end, or a
       * relocation). An answer to a request takes the place of its call: never overlapped.
       */
      const deliver = (id: string, run: RunningCommand, { end, outputs }: Ended) =>
        Effect.gen(function* () {
          const ran: RanCommand = {
            command: run.command,
            stdout: yield* shown(outputs.stdout),
            stderr: yield* shown(outputs.stderr),
            end,
          }
          // Still shown as it ran until Claude has it (released after): the conversation shows
          // it from then on, without a moment where it shows nowhere.
          if (run.request !== null) {
            const message = commandMessageOf(ran)
            const answered = yield* sessions
              .answer(
                id,
                run.request,
                new Deny({ reason: `${SESSION_MODEL_TEXTS.ranByPerson}\n${message}` }),
              )
              .pipe(
                Effect.as(true),
                Effect.orElseSucceed(() => false),
              )
            if (answered) return
          }
          // A session no longer held has nobody to tell.
          const began = standings.get(run.run)
          const now = yield* sessions.get(id).pipe(Effect.option)
          const overlapped =
            began !== undefined &&
            Option.isSome(now) &&
            (began.underWay ||
              isUnderWay(now.value.status) ||
              now.value.updatedAt !== began.updatedAt)
          const message = commandMessageOf(overlapped ? { ...ran, overlapped: true } : ran)
          yield* sessions.send(id, message).pipe(Effect.ignore)
        })

      return SessionCommands.of({
        all: running,

        run: Effect.fn("sessions.SessionCommands.run")(function* (id, command, request) {
          const session = yield* sessions.get(id)
          const text = command.trim()
          if (text === "") return yield* refused(SessionsMessages.text("emptyCommand"))
          if (request !== null) {
            if (!session.pending.some((one) => one.id === request)) {
              return yield* refused(SessionsMessages.text("notAsked"))
            }
            if (commandOfRequest(session, request) === null) {
              return yield* refused(SessionsMessages.text("notACommand"))
            }
          }
          const there = yield* fs.exists(session.cwd).pipe(Effect.orElseSucceed(() => false))
          if (!there) {
            return yield* refused(SessionsMessages.text("folderMissing", { cwd: session.cwd }))
          }
          const run: RunningCommand = {
            run: crypto.randomUUID(),
            command: yield* redactor.scrub(text),
            request,
            startedAt: yield* Clock.currentTimeMillis,
            stdout: "",
            stderr: "",
          }
          // One at a time: taken in one step, so that two runs at once cannot both start.
          const taken = yield* SubscriptionRef.modify(running, (all) =>
            all.has(id) ? [false, all] : [true, new Map(all).set(id, run)],
          )
          if (!taken) return yield* refused(SessionsMessages.text("commandRunning"))
          const stop = yield* Deferred.make<void>()
          stops.set(run.run, stop)
          standings.set(run.run, {
            underWay: isUnderWay(session.status),
            updatedAt: session.updatedAt,
          })
          yield* Effect.forkIn(
            execute(id, session.cwd, run, text, stop).pipe(
              Effect.flatMap((ended) => deliver(id, run, ended)),
              Effect.ensuring(release(id, run.run)),
              Effect.annotateLogs({ owner: "core.sessions", session: id }),
            ),
            scope,
          )
          return run
        }),

        stop: Effect.fn("sessions.SessionCommands.stop")(function* (id, run) {
          yield* sessions.get(id)
          const stop = stops.get(run)
          if (stop === undefined || (yield* SubscriptionRef.get(running)).get(id)?.run !== run) {
            return yield* refused(SessionsMessages.text("commandNotRunning"))
          }
          yield* Deferred.succeed(stop, undefined)
        }),

        watch: (id) =>
          Stream.unwrap(
            Effect.map(sessions.get(id), () =>
              SubscriptionRef.changes(running).pipe(
                Stream.map((all) => all.get(id) ?? null),
                Stream.changes,
              ),
            ),
          ),
      })
    }),
  )
}
