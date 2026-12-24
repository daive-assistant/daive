import { resolve } from "node:path"
import {
  Allow,
  AssistantText,
  AssistantThinking,
  isTextKey,
  PastSession,
  PermissionRequest,
  type QuotaWindow,
  TOOL_RESULT_LIMIT,
  ToolResult,
  ToolUse,
  TurnFinished,
  type TurnUsage,
  UserMessage,
} from "@daive/sdk/contracts"
import type { ScriptedConversation, Step } from "@daive/sdk/sandbox"
import { ChildEnv } from "@daive/sdk/server"
import {
  Cause,
  Clock,
  Deferred,
  Effect,
  Exit,
  Fiber,
  FileSystem,
  Layer,
  Option,
  Path,
  Queue,
  Stream,
} from "effect"
import { Home, isWithin } from "../../../platform/index.ts"
import { GitRunner } from "../../../workspaces/index.ts"
import { SESSION_MODEL_TEXTS } from "../../domain/ModelTexts.ts"
import {
  ClaudeCode,
  ClaudeCodeError,
  type ConversationEvent,
  type ConversationRequest,
  type TaskOutputRead,
} from "../../ports/ClaudeCode.ts"
import { withTurnSpans } from "../turnSpans.ts"
import { CORE_CONVERSATIONS, echo } from "./conversations/index.ts"
import {
  type AnyConversation,
  commandConversationOf,
  conversationCommandOf,
  type EngineHost,
  firstMessageConversationOf,
  type Outcome,
  openedConversationOf,
  type Played,
  playTurn,
  redirectReasonOf,
  stepsOf,
  withRemotes,
} from "./engine.ts"
import {
  keptOutput,
  openPlayed,
  type PlayedOutput,
  type PlayedSession,
  type TranscriptEvent,
} from "./played.ts"
import { quotaAt } from "./quota.ts"
import { scriptedSlashCommands } from "./slashCommands.ts"
import { LiveTasks, SCRIPTED_OUTPUTS } from "./tasks.ts"

/** The model a scripted conversation says it runs. */
export const SCRIPTED_MODEL = "scripted"

/**
 * What the scripted Claude Code shares with the composition root that made it: the cues its
 * sessions wait for (`Happen`), what the next session plays, the sandbox's faults and pace, and
 * every conversation it was asked to open (tests read them). Made before the app, filled while it
 * runs.
 */
export class ScriptedHub {
  /** Every conversation opened, the latest last. */
  readonly opened: Array<ConversationRequest> = []
  /** The pace from the next step on, set live by the root (the Devtools); `null`: the layer's. */
  pace: number | null = null
  /**
   * While set, every turn that starts plays this instead of its conversation: it fails, or hits
   * the quota (a fault of the sandbox). A turn a restart cut goes on as it was.
   */
  turnFault: "fail" | "quota" | null = null
  /** While set, every conversation opened waits for it before it starts (a test's latch). */
  holdOpen: Deferred.Deferred<void> | null = null
  /** The ids of the conversations it can play: the layer says them once it is built. */
  conversations: ReadonlySet<string> = new Set()
  /** The address of each plugin's fake remote, by its id (`{remote:<plugin>}`). */
  remotes: Readonly<Record<string, string>> = {}
  /** What the next session opened plays (`PlayConversation`), until one takes it. */
  #next: string | null = null
  /**
   * Claude's limit reached until this time, as `SandboxControl.setQuota` set it; `null`: the
   * windows move by themselves (`quotaAt`).
   */
  quotaReachedUntil: number | null = null
  /** The windows read, whatever the clock says (a test's); `null`: `quotaAt`. */
  quotaWindows: ReadonlyArray<QuotaWindow> | null = null
  /** The quota cannot be read: Claude Code's `/usage` fails (a test's). */
  quotaUnreadable = false
  /**
   * The names under which Claude Code holds an agent of its own (a `.claude/agents/<name>.md`):
   * a process lists them with another description than Daive's, whatever it was given.
   */
  readonly shadowed = new Set<string>()
  /**
   * While set, a call of `Agent` runs without Daive's gate, as a Claude Code that ignored its hook
   * would (a test's): what the net under the gate is for.
   */
  skipsGate = false
  /**
   * While set, a call of `Agent` the gate asks about runs on Claude's own input without its card,
   * as a Claude Code whose `canUseTool` a hook's `ask` never reached would (a test's).
   */
  skipsCard = false
  /** What the next sessions opened for an action play, by action, in order, until each is taken. */
  readonly #nextByAction = new Map<string, Array<string>>()
  readonly #waiting = new Map<string, Array<Deferred.Deferred<void>>>()

  /**
   * The next session opened plays `conversation`, in place of whatever was asked before (the
   * Devtools' `PlayConversation`); with `action` (`agent:review-security`), the next session
   * opened for that action only, so that several opening at once each play their own: asked again
   * for the same action, the session after it, in order. `false`, and nothing changes, for a
   * conversation it lacks.
   */
  playNext(conversation: string, action?: string): boolean {
    if (!this.conversations.has(conversation)) return false
    if (action === undefined) this.#next = conversation
    else this.#nextByAction.set(action, [...(this.#nextByAction.get(action) ?? []), conversation])
    return true
  }

  /**
   * What a new session plays, once: what was asked for its action first, else what was asked for
   * the next session; `null` when nothing was asked.
   */
  takeNext(action?: string): string | null {
    if (action !== undefined) {
      const [bound, ...rest] = this.#nextByAction.get(action) ?? []
      if (bound !== undefined) {
        if (rest.length === 0) this.#nextByAction.delete(action)
        else this.#nextByAction.set(action, rest)
        return bound
      }
    }
    const next = this.#next
    this.#next = null
    return next
  }

  /** Holds until `cue` happens. */
  wait(cue: string): Effect.Effect<void> {
    const waiting = this.#waiting
    return Effect.gen(function* () {
      const done = yield* Deferred.make<void>()
      waiting.set(cue, [...(waiting.get(cue) ?? []), done])
      yield* Deferred.await(done).pipe(
        Effect.ensuring(
          Effect.sync(() => {
            const left = (waiting.get(cue) ?? []).filter((one) => one !== done)
            if (left.length === 0) waiting.delete(cue)
            else waiting.set(cue, left)
          }),
        ),
      )
    })
  }

  /** Releases whatever waits for `cue`; says how many waited. */
  happen(cue: string): Effect.Effect<number> {
    const waiting = this.#waiting
    return Effect.gen(function* () {
      const released = waiting.get(cue) ?? []
      waiting.delete(cue)
      for (const done of released) yield* Deferred.succeed(done, undefined)
      return released.length
    })
  }

  /**
   * Releases the oldest of what waits for `cue`, the others waiting on; says whether one waited.
   */
  releaseOne(cue: string): Effect.Effect<boolean> {
    const waiting = this.#waiting
    return Effect.gen(function* () {
      const [oldest, ...rest] = waiting.get(cue) ?? []
      if (oldest === undefined) return false
      if (rest.length === 0) waiting.delete(cue)
      else waiting.set(cue, rest)
      yield* Deferred.succeed(oldest, undefined)
      return true
    })
  }

  /**
   * Whether a scripted process answers for the output of a command, as the real one does through
   * its hidden `getTaskOutput`: `false` plays a Claude Code that lacks it, so that only the file of a
   * report is left.
   */
  hiddenTaskOutput = true

  /**
   * The file a report of `task` of `session` names for what it printed (`null`: none), under
   * `SCRIPTED_OUTPUTS`, which is all a scripted `outputFile` reads: a test sets another path to
   * see it refused.
   */
  outputFileOf: (session: string, task: string) => string | null = (session, task) =>
    `${SCRIPTED_OUTPUTS}/${session}/${task}.output`

  /** The tasks whose thread was read, by `<session>/<task>`, the latest last (tests read them). */
  readonly threadsRead: Array<string> = []

  /** The cues some session waits for now. */
  get waitedFor(): ReadonlyArray<string> {
    return [...this.#waiting.keys()]
  }
}

export interface ScriptedOptions {
  readonly hub: ScriptedHub
  /** Conversations beside the core's (the plugins'); an id given twice is refused at start. */
  readonly conversations?: ReadonlyArray<ScriptedConversation>
  /** Milliseconds before each step: 0 in tests, 400 in the sandbox, 900 for videos. */
  readonly pace: number
}

/** What a turn plays while the sandbox makes every turn fail: Claude Code's own words. */
const faultStep = (fault: "fail" | "quota"): Step =>
  fault === "quota"
    ? { _tag: "Quota", resetsInMs: 60 * 60_000 }
    : { _tag: "Fail", message: "API Error: 500 Internal server error (a fault of the sandbox)." }

/**
 * The conversations a Claude Code plays, by id, in the order a `plays` match takes the first: the
 * core's, then `extra`'s. An id given twice is a bug of whoever gave them.
 */
export const conversationsById = (
  core: ReadonlyArray<AnyConversation>,
  extra: ReadonlyArray<AnyConversation>,
): ReadonlyMap<string, AnyConversation> => {
  const seen = new Set<string>()
  for (const one of [...core, ...extra]) {
    if (seen.has(one.id)) throw new Error(`Two scripted conversations are named ${one.id}.`)
    seen.add(one.id)
  }
  return new Map([...core, ...extra].map((one) => [one.id, one]))
}

/** A report's file of a scripted command: `SCRIPTED_OUTPUTS/<session>/<task>.output`. */
const SCRIPTED_OUTPUT_FILE = new RegExp(`^${SCRIPTED_OUTPUTS}/([^/]+)/([^/]+)\\.output$`)

/** What a scripted command printed, as Claude Code gives it; nothing printed is an empty output. */
const outputReadOf = (kept: PlayedOutput | undefined): TaskOutputRead => {
  const text = kept?.text ?? ""
  const bytes = kept?.bytes ?? 0
  return {
    output: text,
    totalBytes: bytes,
    truncated: bytes > new TextEncoder().encode(text).length,
  }
}

/** What a scripted process answers: a message, or a task of the background that ended. */
type Inbound =
  | { readonly _tag: "Message"; readonly text: string }
  | {
      readonly _tag: "Wake"
      /** The turn that started the task, and its message. */
      readonly turn: number
      readonly message: string
      readonly steps: ReadonlyArray<Step>
    }

/** What a played step becomes, as Claude Code tells it. */
const eventOf = (played: Played): ConversationEvent => {
  switch (played._tag) {
    case "Say":
      return new AssistantText({ text: played.text })
    case "Think":
      return new AssistantThinking({ text: played.text })
    case "Draft":
      return { _tag: "ConversationDraft", block: played.block, text: played.text }
    case "Result":
      return { _tag: "StructuredOutput", value: played.value }
    case "ToolUse":
      return new ToolUse({ id: played.id, tool: played.tool, input: played.input })
    case "ToolResult":
      return new ToolResult({
        id: played.id,
        isError: played.isError,
        text: played.text.slice(0, TOOL_RESULT_LIMIT),
      })
    default:
      // What Claude Code tells of its tasks, as it is.
      return played
  }
}

/** The context window of the scripted model, as Claude Code would tell it. */
export const SCRIPTED_WINDOW = 200_000

/** What each scripted answer costs: fake, and said so in the sandbox. */
export const SCRIPTED_ANSWER_USD = 0.01

/**
 * The running totals of a scripted process after `answers` answers: each reads 1,200 input, 300
 * output and 9,000 cache read tokens under the model `scripted`.
 */
export const scriptedUsageAt = (answers: number): TurnUsage => ({
  models: {
    [SCRIPTED_MODEL]: {
      input: answers * 1_200,
      output: answers * 300,
      cacheRead: answers * 9_000,
      cacheWrite: 0,
      webSearches: 0,
      costUsd: answers * SCRIPTED_ANSWER_USD,
    },
  },
})

/**
 * What the context of a scripted conversation holds after `turns` turns, as Claude Code tells it:
 * the last call's counts, then the window. It grows by turn, as a real one does.
 */
const contextAt = (turns: number): ReadonlyArray<ConversationEvent> => [
  {
    _tag: "ContextMeasured",
    model: SCRIPTED_MODEL,
    inputTokens: 6,
    cacheCreationTokens: 2_400,
    cacheReadTokens: 16_000 + turns * 9_500,
    outputTokens: 850,
  },
  {
    _tag: "ContextWindows",
    windows: [{ model: SCRIPTED_MODEL, canonical: null, tokens: SCRIPTED_WINDOW }],
  },
]

/**
 * What Claude Code keeps in its transcript: what was said and called, no draft, no structured
 * output, nothing of its tasks (a subagent's thread is kept apart).
 */
const kept = (event: ConversationEvent): TranscriptEvent | null => {
  switch (event._tag) {
    case "AssistantText":
    case "AssistantThinking":
    case "ToolUse":
    case "ToolResult":
      return event
    default:
      return null
  }
}

const failed = (text: string): Outcome => ({ isError: true, text })

/**
 * The `ClaudeCode` port played from conversations: no process, no model, no
 * network. A session plays what `ScriptedHub.playNext` bound it to, the conversation made for its
 * action, or `echo`, until a message starting with `/conversation <id>` picks another;
 * message n answers turn n of its conversation (beyond, the last turn again). What it plays is kept in
 * `<home>/claude-code.json`, so that its transcript survives a restart, and an ask a restart cut is
 * asked again by the next message.
 */
export const ScriptedClaudeCode = {
  layer: (
    options: ScriptedOptions,
  ): Layer.Layer<ClaudeCode, never, Home | FileSystem.FileSystem | Path.Path | GitRunner> =>
    Layer.effect(
      ClaudeCode,
      Effect.gen(function* () {
        const { hub } = options
        const paceNow = () => hub.pace ?? options.pace
        const sleepFor = (ms: number) => (ms > 0 ? Effect.sleep(ms) : Effect.void)
        const conversations = conversationsById(CORE_CONVERSATIONS, options.conversations ?? [])
        hub.conversations = new Set(conversations.keys())
        const fs = yield* FileSystem.FileSystem
        const path = yield* Path.Path
        const git = yield* GitRunner
        // Its sessions' environment, when the app gives one: where its personal skills are.
        const childEnv = Option.getOrNull(yield* Effect.serviceOption(ChildEnv))
        const played = yield* Effect.orDie(openPlayed(yield* Home))
        // The session's window of the plan opens now (`quotaAt`), not at an hour of the clock.
        const quotaSince = yield* Clock.currentTimeMillis
        let toolIds = 0
        // Across processes, as Claude Code's ids: a task of a closed process is never named again.
        let taskIds = 0

        const open = Effect.fn("sessions.ClaudeCode.open")(function* (
          request: ConversationRequest,
        ) {
          hub.opened.push(request)
          if (hub.holdOpen !== null) yield* Deferred.await(hub.holdOpen)
          const id = request.sessionId
          const scope = yield* Effect.scope
          const events = yield* Queue.unbounded<ConversationEvent, Cause.Done>()
          yield* Effect.addFinalizer(() => Queue.end(events))
          yield* Queue.offer(events, { _tag: "ConversationStarted", model: SCRIPTED_MODEL })
          // Its slash commands when it starts, and again when a turn changed them.
          let commands = ""
          const tellCommands = Effect.gen(function* () {
            const list = yield* scriptedSlashCommands(
              fs,
              path,
              request.cwd,
              childEnv?.forClaudeCode ?? null,
              request.plugins,
            )
            const now = JSON.stringify(list)
            if (now === commands) return
            commands = now
            yield* Queue.offer(events, { _tag: "SlashCommandsChanged", slashCommands: list })
          })
          yield* tellCommands

          // A session played for the first time takes what was asked for the next one to play.
          const before = yield* played.get(id)
          const isNew = before === undefined
          // As Claude Code, which looks for a transcript in the folder of the cwd only: a session
          // resumed elsewhere than it worked is unknown there (`relocate` moves it first).
          if (request.resume && before !== undefined && before.cwd !== request.cwd) {
            return yield* new ClaudeCodeError({
              message: `No conversation found with session ID: ${id}`,
            })
          }
          const bound = isNew ? hub.takeNext(request.action) : null
          const created = (): PlayedSession => ({
            id,
            cwd: request.cwd,
            title: request.title ?? path.basename(request.cwd),
            conversation: bound ?? openedConversationOf(conversations.values(), request) ?? echo.id,
            turn: 0,
            transcript: [],
            open: null,
            updatedAt: 0,
          })
          const change = (f: (session: PlayedSession) => PlayedSession) =>
            Effect.flatMap(Clock.currentTimeMillis, (now) =>
              played.update(id, created, (session) => ({ ...f(session), updatedAt: now })),
            )
          const keep = (event: TranscriptEvent) =>
            change((session) => ({ ...session, transcript: [...session.transcript, event] }))
          const opened = yield* change((session) => session)

          /** An ask a restart cut is asked again by the first message only. */
          let resuming = request.resume
          /**
           * How many answers the running totals count: each costs a cent. A resumed process
           * carries on from its transcript's, as Claude Code does when it saved one.
           */
          let turns = request.resume ? (opened.answered ?? 0) : 0
          /** The end of one more answer, with the running totals Claude Code would give. */
          const finished = (error: string | null, durationMs: number | null) =>
            Effect.gen(function* () {
              turns += 1
              const answered = turns
              yield* change((session) => ({ ...session, answered }))
              return new TurnFinished({
                error,
                costUsd: answered * SCRIPTED_ANSWER_USD,
                reportedUsd: answered * SCRIPTED_ANSWER_USD,
                usage: scriptedUsageAt(answered),
                durationMs,
              })
            })
          /** What it answers, one at a time, in the order they came. */
          const inbox = yield* Queue.unbounded<Inbound>()
          /** Its tasks: their steps play in the process, beside its turns. */
          const tasks = new LiveTasks({
            scope,
            tell: (event) => Effect.asVoid(Queue.offer(events, event)),
            nextId: () => `scripted-task-${++taskIds}`,
            outputFile: (task) => hub.outputFileOf(id, task),
          })
          let current: Fiber.Fiber<void> | null = null
          let interrupting = false
          /** The turn under way stopped at an ask nobody answered in time (parked). */
          let parking = false
          /** What "Always allow" allowed, for the rest of the answer. */
          const granted = new Set<string>()

          /** Whether it may write `target`: in its folder, or in one the session reaches. */
          const mayWrite = (target: string) =>
            Effect.gen(function* () {
              const { edits } = (yield* request.reach ?? Effect.succeed(null)) ?? { edits: [] }
              return [request.cwd, ...edits].some(
                (folder) => target !== folder && isWithin(target, folder),
              )
            })

          /** The host of one turn, `turn` of `message`. */
          const hostOf = (turn: number, message: string): EngineHost => ({
            redirected: (tool) => redirectReasonOf(request.redirects ?? [], tool),
            pause: Effect.suspend(() => sleepFor(paceNow())),
            // Drafts every `pace / 5`; at pace 0, all at once, as a fast model streams.
            draftPause: Effect.suspend(() => {
              const pace = paceNow()
              return sleepFor(pace > 0 ? Math.max(1, Math.round(pace / 5)) : 0)
            }),
            emit: (played) =>
              Effect.gen(function* () {
                const event = eventOf(played)
                yield* Queue.offer(events, event)
                // What the call's `tool_use_result` says of the task it started.
                if (played._tag === "ToolResult" && played.settled !== undefined) {
                  yield* Queue.offer(events, {
                    _tag: "CallAnswered",
                    toolUse: played.id,
                    settled: played.settled,
                  })
                }
                const transcript = kept(event)
                if (transcript !== null) yield* keep(transcript)
              }),
            ask: (ask, place) =>
              Effect.gen(function* () {
                // Allowed for the rest of the answer already: Claude Code does not ask again.
                if (ask.grants.length > 0 && ask.grants.every((grant) => granted.has(grant))) {
                  return new Allow()
                }
                yield* change((session) => ({
                  ...session,
                  open: { turn, message, cursor: place.cursor, answers: place.answers },
                }))
                const outcome = yield* request.ask(
                  new PermissionRequest({
                    id: ask.id,
                    tool: ask.tool,
                    input: ask.input,
                    title: null,
                    reason: null,
                    preview: null,
                    grants: ask.grants,
                  }),
                )
                if (outcome._tag === "Parked") {
                  // Told no, and stopped there: the ask stays open for the next message.
                  const result = new ToolResult({
                    id: ask.id,
                    isError: true,
                    text: SESSION_MODEL_TEXTS.parked,
                  })
                  yield* Queue.offer(events, result)
                  yield* keep(result)
                  parking = true
                  return yield* Effect.interrupt
                }
                yield* change((session) => ({ ...session, open: null }))
                if (outcome._tag === "Allow" && outcome.always === true) {
                  for (const grant of ask.grants) granted.add(grant)
                }
                // A rendered input is a subagent's alone, which `gateAgent` asks.
                return outcome._tag === "AllowWith" ? new Allow() : outcome
              }),
            // As Claude Code's `PreToolUse` hook on `Agent`, then `canUseTool` when it asks.
            gateAgent: (call, place) =>
              Effect.gen(function* () {
                const gate = request.gate
                if (gate === undefined || hub.skipsGate) {
                  return { _tag: "Run", input: call.input } as const
                }
                const said = yield* gate(call)
                switch (said._tag) {
                  case "NotOurs":
                    return { _tag: "Run", input: call.input } as const
                  case "Allow":
                    return { _tag: "Run", input: said.input } as const
                  case "Deny":
                    return { _tag: "Refused", text: said.reason } as const
                  case "Ask":
                    if (hub.skipsCard) return { _tag: "Run", input: call.input } as const
                    break
                }
                yield* change((session) => ({
                  ...session,
                  open: { turn, message, cursor: place.cursor, answers: place.answers },
                }))
                const outcome = yield* request.ask(
                  new PermissionRequest({
                    id: call.toolUse,
                    tool: "Agent",
                    input: call.input,
                    title: null,
                    reason: null,
                    preview: null,
                    grants: [],
                  }),
                )
                if (outcome._tag === "Parked") {
                  const result = new ToolResult({
                    id: call.toolUse,
                    isError: true,
                    text: SESSION_MODEL_TEXTS.parked,
                  })
                  yield* Queue.offer(events, result)
                  yield* keep(result)
                  parking = true
                  return yield* Effect.interrupt
                }
                yield* change((session) => ({ ...session, open: null }))
                switch (outcome._tag) {
                  case "AllowWith":
                    return { _tag: "Run", input: outcome.input } as const
                  case "Deny":
                    return {
                      _tag: "Refused",
                      text: outcome.reason || SESSION_MODEL_TEXTS.denied,
                    } as const
                  default:
                    return { _tag: "Run", input: call.input } as const
                }
              }),
            callDaive: (name, input, id) => {
              const tool = request.tools.find((one) => one.name === name)
              return tool === undefined
                ? Effect.succeed(failed(`No tool ${name}`))
                : tool.call(input, { toolUseId: id }).pipe(
                    Effect.match({
                      onFailure: (error) => failed(error.message),
                      onSuccess: (value): Outcome => ({
                        isError: false,
                        text: JSON.stringify(value ?? null),
                      }),
                    }),
                  )
            },
            writeFile: (file, content, id) =>
              Effect.gen(function* () {
                const target = resolve(request.cwd, file)
                if (!(yield* mayWrite(target))) {
                  return failed(`${file} is outside the working directory.`)
                }
                const written = yield* fs
                  .makeDirectory(path.dirname(target), { recursive: true })
                  .pipe(
                    Effect.andThen(fs.writeFileString(target, content)),
                    Effect.as<Outcome>({
                      isError: false,
                      text: `File created successfully at: ${target}`,
                    }),
                    Effect.catch((error) => Effect.succeed(failed(error.message))),
                  )
                // As Claude Code's `PostToolUse` hook: what Daive did with it goes with its result.
                if (written.isError || request.afterWrite === undefined) return written
                const line = yield* request.afterWrite(target, id)
                return line === null ? written : { ...written, text: `${written.text}\n\n${line}` }
              }),
            editFile: (edit, id) =>
              Effect.gen(function* () {
                const target = resolve(request.cwd, edit.file)
                if (!(yield* mayWrite(target))) {
                  return failed(`${edit.file} is outside the working directory.`)
                }
                const edited = yield* fs.readFileString(target).pipe(
                  Effect.flatMap((content) => {
                    const at = content.indexOf(edit.old)
                    if (edit.old === "" || at < 0) {
                      return Effect.succeed(
                        failed(`String to replace not found in file.\nString: ${edit.old}`),
                      )
                    }
                    return fs
                      .writeFileString(
                        target,
                        content.slice(0, at) + edit.new + content.slice(at + edit.old.length),
                      )
                      .pipe(
                        Effect.as<Outcome>({
                          isError: false,
                          text: `The file ${edit.file} has been updated successfully.`,
                        }),
                      )
                  }),
                  Effect.catch((error) => Effect.succeed(failed(error.message))),
                )
                if (edited.isError || request.afterWrite === undefined) return edited
                const line = yield* request.afterWrite(target, id)
                return line === null ? edited : { ...edited, text: `${edited.text}\n\n${line}` }
              }),
            git: (args) =>
              git.run(request.cwd, args, { okExitCodes: [0] }).pipe(
                Effect.map((output): Outcome => ({ isError: false, text: output.stdout })),
                Effect.catch((error) =>
                  Effect.succeed(
                    failed(isTextKey(error.message) ? error.message.key : error.message.literal),
                  ),
                ),
              ),
            waitCue: (cue) => hub.wait(cue),
            tasks,
            // Once a task of the background ended: a turn of its own, in the turn that started it.
            wake: (then) =>
              Effect.asVoid(Queue.offer(inbox, { _tag: "Wake", turn, message, steps: then })),
            thread: (task, event) =>
              Effect.asVoid(
                change((session) => {
                  const threads = session.threads ?? {}
                  return {
                    ...session,
                    threads: { ...threads, [task]: [...(threads[task] ?? []), event] },
                  }
                }),
              ),
            output: (task, text) =>
              Effect.asVoid(
                change((session) => {
                  const outputs = session.outputs ?? {}
                  return {
                    ...session,
                    outputs: { ...outputs, [task]: keptOutput(outputs[task], text) },
                  }
                }),
              ),
            toolId: Effect.sync(() => `scripted-${++toolIds}`),
            askId: (cursor) => Effect.succeed(`ask-${turn}-${cursor.join(".")}`),
          })

          /** The end of a turn that started at `started`, as Claude Code tells it. */
          const ending = (error: string | null, started: number, refusedInMs?: number) =>
            Effect.gen(function* () {
              const now = yield* Clock.currentTimeMillis
              const durationMs = now - started
              const ended = yield* finished(error, durationMs)
              yield* tellCommands
              yield* Queue.offerAll(events, contextAt(turns))
              // Refused for want of quota: told right before the end in error of the same turn.
              if (refusedInMs !== undefined) {
                yield* Queue.offer(events, {
                  _tag: "TurnRefused",
                  window: "session",
                  model: null,
                  resetsAt: now + refusedInMs,
                })
              }
              yield* Queue.offer(events, ended)
            })

          /** Answers one message: a turn of its conversation, or the turn a restart cut. */
          const answer = (text: string) =>
            Effect.gen(function* () {
              const started = yield* Clock.currentTimeMillis
              granted.clear()
              yield* keep(new UserMessage({ text }))
              const saved = yield* change((session) => session)
              const cut = resuming ? saved.open : null
              resuming = false
              let turn: number
              let message: string
              let conversationId: string
              if (cut !== null) {
                // The turn a restart cut, from its ask: this message only lets it go on.
                ;({ turn, message } = cut)
                conversationId = saved.conversation
              } else {
                const command =
                  conversationCommandOf(text) ??
                  (saved.turn === 0 ? commandConversationOf(conversations.values(), text) : null)
                // A conversation a cue chose wins; else, the first message breaks the tie of the
                // conversations made for the session's action (`plays.firstMessage`).
                const byFirstMessage =
                  command === null && saved.turn === 0 && bound === null
                    ? firstMessageConversationOf(conversations.values(), request, text)
                    : undefined
                conversationId = command?.id ?? byFirstMessage ?? saved.conversation
                turn = command === null ? saved.turn : 0
                message = command?.rest ?? text
                yield* change((session) => ({
                  ...session,
                  conversation: conversationId,
                  turn: turn + 1,
                }))
              }
              const conversation = conversations.get(conversationId)
              const fault = cut === null ? hub.turnFault : null
              const host = hostOf(turn, message)
              const end =
                fault !== null
                  ? yield* playTurn(host, [faultStep(fault)])
                  : conversation === undefined
                    ? { error: `Unknown conversation ${conversationId}.` }
                    : yield* playTurn(
                        host,
                        withRemotes(stepsOf(conversation, turn, message), hub.remotes),
                        cut === null ? undefined : { cursor: cut.cursor, answers: cut.answers },
                      )
              yield* ending(end.error, started, end.refusedInMs)
            })

          /**
           * A turn Claude Code starts by itself once a task of the background ended: no message,
           * the steps the task was started with, in the turn that started it.
           */
          const wake = (woken: Extract<Inbound, { readonly _tag: "Wake" }>) =>
            Effect.gen(function* () {
              const started = yield* Clock.currentTimeMillis
              granted.clear()
              const end = yield* playTurn(hostOf(woken.turn, woken.message), woken.steps)
              yield* ending(end.error, started, end.refusedInMs)
            })

          // One at a time, in the order they came.
          yield* Effect.forkIn(
            Effect.forever(
              Effect.gen(function* () {
                const inbound = yield* Queue.take(inbox)
                const fiber = yield* Effect.forkChild(
                  inbound._tag === "Message" ? answer(inbound.text) : wake(inbound),
                )
                current = fiber
                const exit = yield* Fiber.await(fiber)
                current = null
                if (Exit.isSuccess(exit)) return
                // Parked: the ask stays open, and the next message goes on from it.
                // Interrupted by the person: what it asked is no longer asked. Anything else
                // is a bug of a conversation or a tool, said as Claude Code would say an error.
                const parked = parking
                const byPerson = interrupting || parked
                parking = false
                interrupting = false
                if (parked) resuming = true
                else if (byPerson) yield* change((session) => ({ ...session, open: null }))
                yield* Queue.offer(
                  events,
                  yield* finished(
                    byPerson ? null : `The scripted turn failed: ${Cause.pretty(exit.cause)}`,
                    null,
                  ),
                )
              }),
            ),
            scope,
          )

          return yield* withTurnSpans({
            events: Stream.fromQueue(events),
            send: (text: string) => Effect.asVoid(Queue.offer(inbox, { _tag: "Message", text })),
            // The turn, and the tasks of the foreground it waits on; without
            // `perTaskStopAffordance`, every task of the process too, as Claude Code does.
            interrupt: Effect.suspend(() => {
              const fiber = current
              const turn =
                fiber === null
                  ? Effect.void
                  : Effect.suspend(() => {
                      interrupting = true
                      return Effect.asVoid(Fiber.interrupt(fiber))
                    })
              return request.perTaskStopAffordance === true
                ? turn
                : Effect.andThen(turn, tasks.stopAll)
            }),
            stopTask: (task) =>
              Effect.flatMap(tasks.stop(task), (known) =>
                known
                  ? Effect.void
                  : Effect.fail(new ClaudeCodeError({ message: `No task ${task}` })),
              ),
            background: (toolUse) => tasks.release(toolUse),
            taskOutput: (task) =>
              Effect.gen(function* () {
                if (!hub.hiddenTaskOutput || !tasks.knows(task)) return null
                return outputReadOf((yield* played.get(id))?.outputs?.[task])
              }),
            // A scripted Claude Code runs no model: options change nothing it plays, and it takes
            // the mode asked.
            configure: (options) => Effect.succeed(options.permissionMode),
            // What it was given, but the names it holds an agent of its own under.
            agents: Effect.sync(() => [
              { name: "general-purpose", description: "Claude Code's own agent." },
              ...(request.subagents ?? []).map(({ key, look }) => ({
                name: key,
                description: hub.shadowed.has(key)
                  ? "An agent of this project's .claude/agents folder."
                  : look.description,
              })),
            ]),
          })
        })

        const pastOf = (session: PlayedSession) =>
          new PastSession({
            id: session.id,
            title: session.title,
            // As Claude Code's own: a summary, and no name the person gave.
            name: null,
            cwd: session.cwd,
            gitBranch: null,
            lastModified: session.updatedAt,
          })

        return ClaudeCode.of({
          open,
          pastSessions: Effect.fn("sessions.ClaudeCode.pastSessions")((limit) =>
            Effect.map(played.all, (all) =>
              all
                .toSorted((a, b) => b.updatedAt - a.updatedAt)
                .slice(0, limit)
                .map(pastOf),
            ),
          ),
          pastSession: Effect.fn("sessions.ClaudeCode.pastSession")((id) =>
            Effect.map(played.get(id), (session) =>
              session === undefined ? null : pastOf(session),
            ),
          ),
          quota: Effect.flatMap(Clock.currentTimeMillis, (now) =>
            hub.quotaUnreadable
              ? Effect.fail(new ClaudeCodeError({ message: "The usage could not be read." }))
              : Effect.succeed(hub.quotaWindows ?? quotaAt(now, hub.quotaReachedUntil, quotaSince)),
          ),
          transcript: Effect.fn("sessions.ClaudeCode.transcript")((id) =>
            Effect.map(played.get(id), (session) => session?.transcript ?? []),
          ),
          thread: Effect.fn("sessions.ClaudeCode.thread")((session, _cwd, task) =>
            Effect.map(played.get(session), (kept) => {
              hub.threadsRead.push(`${session}/${task}`)
              return kept?.threads?.[task] ?? null
            }),
          ),
          // What a scripted report names: `SCRIPTED_OUTPUTS/<session>/<task>.output`, nothing else.
          outputFile: Effect.fn("sessions.ClaudeCode.outputFile")(function* (path) {
            const named = SCRIPTED_OUTPUT_FILE.exec(path)
            if (named === null) return "refused"
            const [, session, task] = named
            if (session === undefined || task === undefined) return "refused"
            const kept = yield* played.get(session)
            return kept === undefined ? null : outputReadOf(kept.outputs?.[task])
          }),
          relocate: Effect.fn("sessions.ClaudeCode.relocate")(function* (id, _from, to) {
            const kept = yield* played.get(id)
            if (kept === undefined) return
            yield* played.update(
              id,
              () => ({ ...kept, cwd: to }),
              (session) => ({ ...session, cwd: to }),
            )
          }),
        })
      }),
    ),
}
