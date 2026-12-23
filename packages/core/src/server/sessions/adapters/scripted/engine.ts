/**
 * The interpreter of the scripted Claude Code: it plays the steps of a
 * conversation's turn against a host and does no I/O of its own. The host (`ScriptedClaudeCode.ts`)
 * shows what is played, asks the person, calls Daive's tools, writes files, runs git, waits for cues
 * and keeps where a turn stands, so that an ask cut by a restart is asked again.
 */
import {
  AssistantText,
  AssistantThinking,
  type PermissionDecision,
  parsePluginMessage,
  TOOL_RESULT_LIMIT,
  ToolResult,
  ToolUse,
  UserMessage,
} from "@daive/sdk/contracts"
import type {
  ConversationQuestion,
  ScriptedConversation,
  ScriptedTaskEnd,
  ScriptedTaskKind,
  Step,
} from "@daive/sdk/sandbox"
import { Clock, Deferred, Effect, Predicate } from "effect"
import { callTextOf, type Settled, type TaskEvent } from "../../domain/taskEvents.ts"
import type { TranscriptEvent } from "./played.ts"
import type { LiveTask, LiveTasks, TaskEnd } from "./tasks.ts"

/** What Claude Code shows of a turn, in the order it plays. */
export type Played =
  | { readonly _tag: "Say"; readonly text: string }
  | { readonly _tag: "Think"; readonly text: string }
  /** The block being written, whole so far: streamed before its `Say` or `Think`. */
  | { readonly _tag: "Draft"; readonly block: "text" | "thinking"; readonly text: string }
  /** A declared result (an agent's verdict): the structured output of the answer. */
  | { readonly _tag: "Result"; readonly value: unknown }
  | {
      readonly _tag: "ToolUse"
      readonly id: string
      readonly tool: string
      readonly input: unknown
    }
  | {
      readonly _tag: "ToolResult"
      readonly id: string
      readonly isError: boolean
      readonly text: string
      /**
       * What it says of the task its call started (Claude Code's `tool_use_result`): it ended, or
       * went to the background; absent for a call that started none.
       */
      readonly settled?: Settled
    }
  /** What Claude Code tells of its tasks and of what slows it down, as the port carries it. */
  | TaskEvent

/** What a tool, a file write or git gave back. */
export interface Outcome {
  readonly isError: boolean
  readonly text: string
}

/** A branch of a step that holds steps. */
export type Branch = "allowed" | "denied" | "then" | "approved" | "keepPlanning" | "steps"

/**
 * Where a step stands in a turn: its index, then for a step inside a branch the branch and the
 * index there (`[2, "allowed", 0]`).
 */
export type Cursor = ReadonlyArray<number | string>

/** What the person is asked: the call, shown before as a `ToolUse` of the same id. */
export interface AskSpec {
  readonly id: string
  readonly tool: string
  readonly input: unknown
  /** What "Always allow" would allow, in Claude Code's words (`Bash(npm test:*)`). */
  readonly grants: ReadonlyArray<string>
}

/** Where an ask stands, for the host to keep: asked again from there after a restart. */
export interface AskPlace {
  readonly cursor: Cursor
  /** The answers given so far in the turn (`{answers}`), `null` before any. */
  readonly answers: string | null
}

/**
 * What Daive's gate says of a call of `Agent` (with the card, when it asks): it runs with `input`,
 * or it is refused, and Claude reads `text`.
 */
export type AgentPassage =
  | { readonly _tag: "Run"; readonly input: Readonly<Record<string, unknown>> }
  | { readonly _tag: "Refused"; readonly text: string }

/** What the interpreter needs of the world. Each call is what Claude Code would do. */
export interface EngineHost {
  /** The pause before each step (the pace); nothing at pace 0. */
  readonly pause: Effect.Effect<void>
  /** The pause between two drafts of a block; `null`: blocks come whole, without drafts. */
  readonly draftPause: Effect.Effect<void> | null
  readonly emit: (played: Played) => Effect.Effect<void>
  readonly ask: (ask: AskSpec, place: AskPlace) => Effect.Effect<PermissionDecision>
  /**
   * Daive's gate on a call of `Agent` (its `PreToolUse` hook), then the card when it asks: how the
   * call goes on. `fromSubagent`: a subagent made it.
   */
  readonly gateAgent: (
    call: {
      readonly toolUse: string
      readonly fromSubagent: boolean
      readonly input: Readonly<Record<string, unknown>>
    },
    place: AskPlace,
  ) => Effect.Effect<AgentPassage>
  /** Calls a tool Daive gave the session, by its name (`todo_add`), for the `tool_use` `id`. */
  readonly callDaive: (tool: string, input: unknown, id: string) => Effect.Effect<Outcome>
  /**
   * Writes a file under the session's folder, for the `tool_use` `id`: what Daive did with it
   * (`ConversationRequest.afterWrite`) ends its result, as the model reads it.
   */
  readonly writeFile: (path: string, content: string, id: string) => Effect.Effect<Outcome>
  /**
   * Replaces `old` by `new` in a file under the session's folder, for the `tool_use` `id`, as the
   * `Edit` tool: the outcome is what its result says.
   */
  readonly editFile: (
    edit: { readonly file: string; readonly old: string; readonly new: string },
    id: string,
  ) => Effect.Effect<Outcome>
  readonly git: (args: ReadonlyArray<string>) => Effect.Effect<Outcome>
  /** Holds until the cue happens (`Happen`). */
  readonly waitCue: (cue: string) => Effect.Effect<void>
  /** The tasks of the process, shared by its turns: where a task's steps play. */
  readonly tasks: LiveTasks
  /** Claude Code answers by itself, without a message: a turn of its own that plays `then`. */
  readonly wake: (then: ReadonlyArray<Step>) => Effect.Effect<void>
  /** Keeps what a subagent did in its thread, as Claude Code writes it beside the transcript. */
  readonly thread: (task: string, event: TranscriptEvent) => Effect.Effect<void>
  /** Keeps what a command printed. */
  readonly output: (task: string, text: string) => Effect.Effect<void>
  /**
   * Why a call of Claude Code's own tool `tool` is refused before it runs (its `PreToolUse` hook,
   * `ConversationRequest.redirects`); `null` or absent: it runs.
   */
  readonly redirected?: (tool: string) => string | null
  /** A fresh id for a tool call. */
  readonly toolId: Effect.Effect<string>
  /** The id of the call asked at `cursor`: the same after a restart, so that it is asked again. */
  readonly askId: (cursor: Cursor) => Effect.Effect<string>
}

/**
 * How a turn ended: `error` is what Claude Code says of a failed one, in its own words.
 * `refusedInMs`: it was refused for want of quota, and the limit resets in that long.
 */
export interface TurnEnd {
  readonly error: string | null
  readonly refusedInMs?: number
}

/** A conversation whose steps depend on the message it answers (`echo`). */
export interface DynamicConversation {
  readonly id: string
  readonly answer: (message: string) => ReadonlyArray<Step>
}

/** A conversation of fixed turns, or one that reads its message. */
export type AnyConversation = ScriptedConversation | DynamicConversation

/** Why `redirects` refuse a call of `tool`; `null` when none names it. */
export const redirectReasonOf = (
  redirects: ReadonlyArray<{ readonly tools: ReadonlyArray<string>; readonly reason: string }>,
  tool: string,
): string | null => redirects.find((one) => one.tools.includes(tool))?.reason ?? null

/** The prefix under which the model sees Daive's tools. */
export const DAIVE_TOOL_PREFIX = "mcp__daive__"

/** `text` with the answers given so far where it says `{answers}`. */
export const withAnswers = (text: string, answers: string | null = null): string =>
  text.replaceAll("{answers}", answers ?? "")

/** `steps` with the address of a plugin's fake remote where they say `{remote:<plugin>}`. */
export const withRemotes = (
  steps: ReadonlyArray<Step>,
  remotes: Readonly<Record<string, string>>,
): ReadonlyArray<Step> => {
  // Steps are plain data, and an address (`http://127.0.0.1:<port>`) needs no escape in JSON.
  const written = JSON.stringify(steps)
  const filled = written.replace(/\{remote:([a-z0-9-]+)\}/g, (as, id) => remotes[id] ?? as)
  return filled === written ? steps : JSON.parse(filled)
}

/** `/conversation <id> <rest>`: the conversation a message asks for, and what it says beyond. */
export const conversationCommandOf = (
  message: string,
): { readonly id: string; readonly rest: string } | null => {
  const match = /^\/conversation\s+(\S+)\s*([\s\S]*)$/.exec(message.trim())
  return match === null ? null : { id: match[1] ?? "", rest: match[2] ?? "" }
}

/**
 * The conversation a session's first message asks for by the command it starts with (`/name …`,
 * `plays.command`), the whole message being what it says. `/conversation` is not one of them.
 */
export const commandConversationOf = (
  conversations: Iterable<AnyConversation>,
  message: string,
): { readonly id: string; readonly rest: string } | null => {
  const name = /^\/([^\s/]+)/.exec(message.trim())?.[1]
  if (name === undefined || name === "conversation") return null
  for (const one of conversations) {
    if ("plays" in one && one.plays?.command === name) return { id: one.id, rest: message }
  }
  return null
}

/** What a session's opening says of who it is: its run's action, the plugin and kind of its origin. */
interface OpenedBy {
  readonly action?: string | undefined
  readonly origin?: { readonly plugin: string; readonly kind: string } | undefined
}

const playsOf = (one: AnyConversation) => ("plays" in one ? one.plays : undefined)

/** Whether a conversation is made for the action or the origin of a session. */
const madeFor = (one: AnyConversation, { action, origin }: OpenedBy): boolean => {
  const plays = playsOf(one)
  if (plays === undefined) return false
  return (
    (action !== undefined && plays.action === action) ||
    (origin !== undefined &&
      plays.origin?.plugin === origin.plugin &&
      plays.origin?.kind === origin.kind)
  )
}

/**
 * The conversation made for a session by what opened it: the action of its run (`plays.action`),
 * else the plugin and kind of its origin (`plays.origin`). One that waits for a first message
 * (`plays.firstMessage`) is not it: `firstMessageConversationOf` picks it once the message is there.
 */
export const openedConversationOf = (
  conversations: Iterable<AnyConversation>,
  request: OpenedBy,
): string | undefined => {
  const all = [...conversations].filter((one) => playsOf(one)?.firstMessage === undefined)
  const { action, origin } = request
  return (
    (action === undefined ? undefined : all.find((one) => playsOf(one)?.action === action)?.id) ??
    (origin === undefined
      ? undefined
      : all.find(
          (one) =>
            playsOf(one)?.origin?.plugin === origin.plugin &&
            playsOf(one)?.origin?.kind === origin.kind,
        )?.id)
  )
}

/**
 * The conversation a session's first message picks among those made for its action or origin
 * (`plays.firstMessage`, a prefix of the text the plugin sent: inside the envelope of a labelled
 * message); the first in the order of the list, `undefined` when none starts it.
 */
export const firstMessageConversationOf = (
  conversations: Iterable<AnyConversation>,
  request: OpenedBy,
  message: string,
): string | undefined => {
  const sent = (parsePluginMessage(message)?.text ?? message).trimStart()
  for (const one of conversations) {
    const prefix = playsOf(one)?.firstMessage
    if (prefix !== undefined && madeFor(one, request) && sent.startsWith(prefix)) return one.id
  }
  return undefined
}

/** The steps that answer message `turn` (from 0): beyond the last turn, the last turn again. */
export const stepsOf = (
  conversation: AnyConversation,
  turn: number,
  message: string,
): ReadonlyArray<Step> => {
  if ("answer" in conversation) return conversation.answer(message)
  const { turns } = conversation
  return turns[Math.min(turn, turns.length - 1)] ?? []
}

/** A tool's result as text: a string as it is (with the answers), anything else as JSON. */
const resultText = (result: unknown, answers: string | null): string =>
  typeof result === "string" ? withAnswers(result, answers) : JSON.stringify(result ?? null)

/** How many drafts a block is streamed in, at most. */
const DRAFTS = 6

/** `text` as Claude Code streams it: growing drafts, then the whole block. */
const stream = (host: EngineHost, block: "text" | "thinking", text: string) =>
  Effect.gen(function* () {
    const { draftPause } = host
    if (draftPause === null) return
    const words = text.split(/(?<=\s)/)
    const size = Math.max(1, Math.ceil(words.length / DRAFTS))
    for (let end = size; end < words.length; end += size) {
      yield* host.emit({ _tag: "Draft", block, text: words.slice(0, end).join("") })
      yield* draftPause
    }
  })

/**
 * What "Always allow" allows for a call, as Claude Code suggests it: a Bash command by its
 * first words (`Bash(npm test:*)`), any other tool by its name.
 */
export const grantsOf = (tool: string, input: unknown): ReadonlyArray<string> => {
  if (tool === "AskUserQuestion" || tool === "ExitPlanMode") return []
  if (tool !== "Bash") return [tool]
  const command =
    typeof input === "object" && input !== null && "command" in input ? String(input.command) : ""
  const [first = "", second] = command.trim().split(/\s+/)
  const prefix = second === undefined || second.startsWith("-") ? first : `${first} ${second}`
  return prefix === "" ? [] : [`Bash(${prefix}:*)`]
}

/** What Claude Code tells the model of a call the person denied. */
const DENIED = "The user doesn't want to proceed with this tool use. The tool use was rejected."

const deniedText = (decision: PermissionDecision) =>
  decision._tag === "Deny" && decision.reason.trim() !== ""
    ? `${DENIED} Reason: ${decision.reason}`
    : DENIED

/** What a played turn keeps between its steps. */
interface Vars {
  answers: string | null
  /** Inside a task: what it says, given back as its result instead of shown. */
  readonly said: Array<string> | null
  /** The task whose steps these are; `null`: the turn's own. */
  readonly task: LiveTask | null
}

type Flow =
  | { readonly stop: false }
  | { readonly stop: true; readonly error: string | null; readonly refusedInMs?: number }

const GO_ON: Flow = { stop: false }
const stop = (error: string | null, refusedInMs?: number): Flow => ({
  stop: true,
  error,
  ...(refusedInMs === undefined ? {} : { refusedInMs }),
})

/** The answers of an `AskUserQuestion`, as later text reads them. */
const answersOf = (decision: PermissionDecision): string =>
  decision._tag === "Answer" ? Object.values(decision.answers).join(", ") : ""

/**
 * The input of a `CallDaive` step as the session calls it: `{answers}` in its strings is the
 * person's answers so far.
 */
export const callInputIn = (input: unknown, answers: string | null): unknown => {
  if (typeof input === "string") return withAnswers(input, answers)
  if (Array.isArray(input)) return input.map((one) => callInputIn(one, answers))
  if (typeof input === "object" && input !== null) {
    return Object.fromEntries(
      Object.entries(input).map(([key, value]) => [key, callInputIn(value, answers)]),
    )
  }
  return input
}

const questionsIn = (questions: ReadonlyArray<ConversationQuestion>, answers: string | null) =>
  questions.map((question) => ({
    question: withAnswers(question.question, answers),
    header: question.header === undefined ? "" : withAnswers(question.header, answers),
    options: question.options.map((option) => ({
      label: withAnswers(option.label, answers),
      description: option.description === undefined ? "" : withAnswers(option.description, answers),
    })),
    multiSelect: question.multiSelect ?? false,
  }))

/** Plays `steps` from `from` (all of them without it); `path` is where they stand in the turn. */
const playSteps = (
  host: EngineHost,
  steps: ReadonlyArray<Step>,
  path: Cursor,
  from: Cursor | undefined,
  vars: Vars,
): Effect.Effect<Flow> =>
  Effect.gen(function* () {
    const start = typeof from?.[0] === "number" ? from[0] : 0
    for (let index = start; index < steps.length; index++) {
      const step = steps[index]
      if (step === undefined) continue
      const rest = index === start && from !== undefined ? from.slice(1) : []
      const flow = yield* playStep(host, step, [...path, index], rest, vars)
      if (flow.stop) return flow
    }
    return GO_ON
  })

/** A tool call shown as Claude Code shows it: its use, then its result. */
const toolCall = (
  host: EngineHost,
  tool: string,
  input: unknown,
  outcome: Effect.Effect<Outcome> | ((id: string) => Effect.Effect<Outcome>),
) =>
  Effect.gen(function* () {
    const id = yield* host.toolId
    yield* host.emit({ _tag: "ToolUse", id, tool, input })
    const { isError, text } = yield* typeof outcome === "function" ? outcome(id) : outcome
    yield* host.emit({ _tag: "ToolResult", id, isError, text })
  })

/** The run of every scripted task: none runs twice. */
const RUN = "r1"

/** What a task plays, whichever step started it. */
interface TaskPlan {
  readonly tool: string
  readonly input: unknown
  /** Claude Code's `task_type`. */
  readonly type: string
  readonly kind: ScriptedTaskKind
  readonly label: string
  readonly agentType: string | null
  readonly background: boolean
  readonly orphan: boolean
  readonly steps: ReadonlyArray<Step>
  readonly end: { readonly state: ScriptedTaskEnd; readonly summary?: string } | undefined
  /** What Claude answers by itself once it ended in the background (the step's `then`). */
  readonly answer: ReadonlyArray<Step> | undefined
  /** What Claude asked it, the first entry of its thread; `null`: it keeps no thread. */
  readonly prompt: string | null
  /** Its failure stops the turn as it stopped it (the `Subagent` step's). */
  readonly carries: boolean
  /** What its call answers once it runs in the background. */
  readonly launched: (toolUse: string, task: string) => string
}

/** Claude Code's `task_type` of each kind, and the tool whose call starts it. */
const TYPE_OF: Readonly<Record<ScriptedTaskKind, string>> = {
  agent: "local_agent",
  shell: "local_bash",
  monitor: "local_bash",
  workflow: "local_workflow",
  other: "remote_agent",
}
const TOOL_OF: Readonly<Record<ScriptedTaskKind, string>> = {
  agent: "Agent",
  shell: "Bash",
  monitor: "Monitor",
  workflow: "Workflow",
  other: "Agent",
}

/** What a `task` step plays. */
const planOfTask = (step: StepOf<"Task">, text: (value: string) => string): TaskPlan => {
  const background = step.background ?? true
  const label = text(step.label)
  const detail = step.detail === undefined ? null : text(step.detail)
  const agentType = step.kind === "agent" ? (step.agent ?? detail ?? "general-purpose") : null
  const prompt = step.prompt === undefined ? label : text(step.prompt)
  const command = detail ?? label
  const input =
    step.kind === "shell"
      ? { command, description: label, run_in_background: background }
      : step.kind === "monitor"
        ? { command, description: label }
        : step.kind === "workflow"
          ? { workflow: label }
          : {
              description: label,
              prompt,
              ...(agentType === null ? {} : { subagent_type: agentType }),
              run_in_background: background,
            }
  const shell = step.kind === "shell" || step.kind === "monitor"
  return {
    tool: TOOL_OF[step.kind],
    input,
    type: step.type ?? TYPE_OF[step.kind],
    kind: step.kind,
    label,
    agentType,
    background,
    orphan: step.orphan ?? false,
    steps: step.steps ?? [],
    end: step.end,
    answer: step.then,
    prompt: step.kind === "agent" ? prompt : null,
    carries: false,
    launched: (_toolUse, task) =>
      shell
        ? `Command running in background with ID: ${task}.`
        : "Async agent launched successfully.",
  }
}

/** The `subagent` step: an agent of the foreground, whose failure fails the turn. */
const planOfSubagent = (step: StepOf<"Subagent">, text: (value: string) => string): TaskPlan => {
  const description = text(step.description)
  return {
    tool: "Task",
    input: { description, prompt: description, subagent_type: "general-purpose" },
    type: TYPE_OF.agent,
    kind: "agent",
    label: description,
    agentType: "general-purpose",
    background: false,
    orphan: false,
    steps: step.steps,
    end: undefined,
    answer: undefined,
    prompt: description,
    carries: true,
    launched: () => "Async agent launched successfully.",
  }
}

/** The `background` step: a command in the background until its cue, then Claude answers. */
const planOfBackground = (
  step: StepOf<"Background">,
  text: (value: string) => string,
): TaskPlan => {
  const command = text(step.command)
  return {
    tool: "Bash",
    input: { command, run_in_background: true },
    type: TYPE_OF.shell,
    kind: "shell",
    label: command,
    agentType: null,
    background: true,
    orphan: false,
    steps: [{ _tag: "WaitCue", cue: step.cue }],
    end: undefined,
    answer: step.then,
    prompt: null,
    carries: false,
    launched: (toolUse) => `Command running in background with ID: ${toolUse}.`,
  }
}

type StepOf<T extends Step["_tag"]> = Extract<Step, { readonly _tag: T }>

/** What Claude Code tells the model of a task I stopped. */
const STOPPED_TEXT = "The task was stopped."

/**
 * The host of the steps of `task`: what they say goes to its thread (when it keeps one), its calls
 * are the subagent's (`TaskCalled`, `TaskAnswered`), and what Claude Code tells of its tasks goes on
 * as it is. A declared result is still the answer's.
 */
const withinTask = (host: EngineHost, task: LiveTask, threaded: boolean): EngineHost => {
  const keep = (event: TranscriptEvent) => (threaded ? host.thread(task.id, event) : Effect.void)
  return {
    ...host,
    draftPause: null,
    emit: (played) => {
      switch (played._tag) {
        case "Say":
          return keep(new AssistantText({ text: played.text }))
        case "Think":
          return keep(new AssistantThinking({ text: played.text }))
        case "Draft":
          return Effect.void
        case "ToolUse":
          return Effect.andThen(
            keep(new ToolUse({ id: played.id, tool: played.tool, input: played.input })),
            host.emit({
              _tag: "TaskCalled",
              agentId: task.id,
              parentToolUse: task.toolUse,
              toolUse: played.id,
              tool: played.tool,
              command: callTextOf(played.tool, played.input),
            }),
          )
        case "ToolResult":
          return Effect.andThen(
            keep(
              new ToolResult({
                id: played.id,
                isError: played.isError,
                text: played.text.slice(0, TOOL_RESULT_LIMIT),
              }),
            ),
            host.emit({
              _tag: "TaskAnswered",
              agentId: task.id,
              parentToolUse: task.toolUse,
              toolUse: played.id,
              isError: played.isError,
              settled: played.settled ?? null,
              endsWithOwner: false,
            }),
          )
        default:
          return host.emit(played)
      }
    },
  }
}

/** How a task ended, from what its steps gave. */
const endOf = (flow: Flow, plan: TaskPlan, said: ReadonlyArray<string>): TaskEnd => {
  const failure = flow.stop && flow.error !== null ? flow.error : null
  const summary = failure ?? plan.end?.summary ?? null
  return {
    state: failure !== null ? "failed" : (plan.end?.state ?? "done"),
    summary,
    text: said.length > 0 ? said.join("\n\n") : (summary ?? "Done."),
  }
}

/**
 * Plays a task at `at`, from `from` inside its steps after a restart: its call, then its steps in a
 * fiber of the process. In the background, its call answers at once; in the foreground, once it
 * ended, I stopped it or it was sent to the background. Stopping the turn that waits on it stops it.
 */
const playTask = (
  host: EngineHost,
  asked: TaskPlan,
  at: Cursor,
  from: Cursor | undefined,
  vars: Vars,
): Effect.Effect<Flow> =>
  Effect.gen(function* () {
    const owner = vars.task
    const toolUse = yield* host.toolId
    yield* host.emit({ _tag: "ToolUse", id: toolUse, tool: asked.tool, input: asked.input })
    let plan = asked
    // A call of `Agent` goes through Daive's gate first, as Claude Code's hook would; not again
    // once a restart came back inside its steps.
    if (asked.tool === "Agent" && from === undefined && Predicate.isObject(asked.input)) {
      const passage = yield* host.gateAgent(
        {
          toolUse,
          fromSubagent: (owner ?? null) !== null,
          input: asked.input as Readonly<Record<string, unknown>>,
        },
        { cursor: at, answers: vars.answers },
      )
      if (passage._tag === "Refused") {
        yield* host.emit({ _tag: "ToolResult", id: toolUse, isError: true, text: passage.text })
        return GO_ON
      }
      const { input } = passage
      plan = {
        ...asked,
        input,
        prompt: typeof input.prompt === "string" ? input.prompt : asked.prompt,
        background:
          typeof input.run_in_background === "boolean" ? input.run_in_background : asked.background,
      }
    }
    const task = yield* host.tasks.start({
      toolUse,
      owner: owner?.id ?? null,
      background: plan.background,
      listed: (id) => ({
        task: id,
        run: RUN,
        type: plan.type,
        label: plan.label,
        agentType: plan.agentType,
        parent: plan.orphan ? `${id}-unseen` : (owner?.id ?? null),
      }),
    })
    yield* host.emit({
      _tag: "TaskStarted",
      task: task.id,
      run: task.run,
      toolUse,
      parent: task.listed.parent,
      type: plan.type,
      agentType: plan.agentType,
      label: plan.label,
      workflow: plan.kind === "workflow" ? plan.label : null,
      background: plan.background,
      hidden: false,
    })
    if (plan.prompt !== null) yield* host.thread(task.id, new UserMessage({ text: plan.prompt }))
    const said: Array<string> = []
    let inner: Flow = GO_ON
    const body = Effect.map(
      playSteps(withinTask(host, task, plan.prompt !== null), plan.steps, [...at, "steps"], from, {
        answers: vars.answers,
        said,
        task,
      }),
      (flow) => {
        inner = flow
        return endOf(flow, plan, said)
      },
    )
    const wake = plan.answer === undefined ? null : host.wake(plan.answer)
    const sentBack = host.emit({
      _tag: "ToolResult",
      id: toolUse,
      isError: false,
      text: plan.launched(toolUse, task.id),
      settled: "background",
    })
    if (plan.background) {
      yield* sentBack
      yield* host.tasks.tellList
      yield* host.tasks.play(task, body, wake)
      return GO_ON
    }
    yield* host.tasks.play(task, body, wake)
    const settled = yield* Deferred.await(task.settled).pipe(
      Effect.onInterrupt(() => Effect.asVoid(host.tasks.stop(task.id))),
    )
    switch (settled._tag) {
      case "Background":
        yield* sentBack
        yield* host.emit({
          _tag: "TaskChanged",
          task: task.id,
          run: task.run,
          status: null,
          label: null,
          endedAt: null,
          error: null,
          background: true,
        })
        yield* host.tasks.tellList
        return GO_ON
      case "Stopped":
        yield* host.emit({
          _tag: "ToolResult",
          id: toolUse,
          isError: true,
          text: STOPPED_TEXT,
          settled: "ended",
        })
        return GO_ON
      case "Cut":
        return yield* Effect.failCause(settled.cause)
      case "Ended": {
        if (settled.state === "stopped") {
          yield* host.emit({
            _tag: "TaskChanged",
            task: task.id,
            run: task.run,
            status: "killed",
            label: null,
            endedAt: yield* Clock.currentTimeMillis,
            error: null,
            background: null,
          })
        }
        yield* host.emit({
          _tag: "ToolResult",
          id: toolUse,
          isError: settled.state === "failed" || settled.state === "stopped",
          text: settled.text,
          settled: settled.state === "silent" ? null : "ended",
        })
        return plan.carries ? inner : GO_ON
      }
    }
  })

/**
 * Plays one step at `at`. `rest` is where to go on inside it after a restart (`["allowed", 0]`):
 * its own ask is not asked again then.
 */
const playStep = (
  host: EngineHost,
  step: Step,
  at: Cursor,
  rest: Cursor,
  vars: Vars,
): Effect.Effect<Flow> =>
  Effect.gen(function* () {
    const [branch, ...within] = rest
    const into = (name: Branch, steps: ReadonlyArray<Step>, inner = vars) =>
      playSteps(host, steps, [...at, name], within.length > 0 ? within : undefined, inner)
    const text = (value: string) => withAnswers(value, vars.answers)
    const inside = within.length > 0 ? within : undefined

    // Back from a restart, inside a branch of this step: straight into it.
    if (typeof branch === "string") {
      switch (step._tag) {
        case "AskPermission":
          return yield* branch === "allowed"
            ? into("allowed", step.allowed)
            : into("denied", step.denied)
        case "AskQuestion":
          return yield* into("then", step.then)
        case "ProposePlan":
          return yield* branch === "approved"
            ? into("approved", step.approved)
            : into("keepPlanning", step.keepPlanning)
        case "Subagent":
          return yield* playTask(host, planOfSubagent(step, text), at, inside, vars)
        case "Task":
          return yield* playTask(host, planOfTask(step, text), at, inside, vars)
        default:
          return GO_ON
      }
    }

    yield* host.pause

    switch (step._tag) {
      case "Say": {
        if (vars.said !== null) {
          // A task's: its result, and its thread.
          vars.said.push(text(step.text))
          yield* host.emit({ _tag: "Say", text: text(step.text) })
          return GO_ON
        }
        yield* stream(host, "text", text(step.text))
        yield* host.emit({ _tag: "Say", text: text(step.text) })
        return GO_ON
      }
      case "Think":
        yield* stream(host, "thinking", text(step.text))
        yield* host.emit({ _tag: "Think", text: text(step.text) })
        return GO_ON
      case "Tool": {
        // A redirected tool is refused before it runs: Claude reads why, never its result.
        const reason = host.redirected?.(step.tool) ?? null
        yield* toolCall(
          host,
          step.tool,
          step.input,
          Effect.succeed(
            reason === null
              ? { isError: step.isError ?? false, text: resultText(step.result, vars.answers) }
              : { isError: true, text: reason },
          ),
        )
        return GO_ON
      }
      case "CallDaive": {
        const name = step.tool.startsWith(DAIVE_TOOL_PREFIX)
          ? step.tool.slice(DAIVE_TOOL_PREFIX.length)
          : step.tool
        const input = callInputIn(step.input, vars.answers)
        yield* toolCall(host, `${DAIVE_TOOL_PREFIX}${name}`, input, (id) =>
          host.callDaive(name, input, id),
        )
        return GO_ON
      }
      case "AskPermission": {
        const id = yield* host.askId(at)
        yield* host.emit({ _tag: "ToolUse", id, tool: step.tool, input: step.input })
        const decision = yield* host.ask(
          { id, tool: step.tool, input: step.input, grants: grantsOf(step.tool, step.input) },
          { cursor: at, answers: vars.answers },
        )
        if (decision._tag === "Deny") {
          yield* host.emit({ _tag: "ToolResult", id, isError: true, text: deniedText(decision) })
          return yield* playSteps(host, step.denied, [...at, "denied"], undefined, vars)
        }
        // Allowed: the call runs. A first `tool` step of the same call is what it gave back.
        const [first] = step.allowed
        const ran =
          first?._tag === "Tool" &&
          first.tool === step.tool &&
          JSON.stringify(first.input) === JSON.stringify(step.input)
            ? first
            : undefined
        yield* host.emit({
          _tag: "ToolResult",
          id,
          isError: ran?.isError ?? false,
          text: ran === undefined ? "" : resultText(ran.result, vars.answers),
        })
        return yield* playSteps(
          host,
          step.allowed,
          [...at, "allowed"],
          ran === undefined ? undefined : [1],
          vars,
        )
      }
      case "AskQuestion": {
        const id = yield* host.askId(at)
        const input = { questions: questionsIn(step.questions, vars.answers) }
        yield* host.emit({ _tag: "ToolUse", id, tool: "AskUserQuestion", input })
        const decision = yield* host.ask(
          { id, tool: "AskUserQuestion", input, grants: [] },
          { cursor: at, answers: vars.answers },
        )
        // Declined: Claude goes no further in this turn.
        if (decision._tag === "Deny") {
          yield* host.emit({ _tag: "ToolResult", id, isError: true, text: deniedText(decision) })
          return stop(null)
        }
        vars.answers = answersOf(decision)
        yield* host.emit({
          _tag: "ToolResult",
          id,
          isError: false,
          text: `User has answered your questions: ${vars.answers}. You can now continue with the user's answers in mind.`,
        })
        return yield* playSteps(host, step.then, [...at, "then"], undefined, vars)
      }
      case "ProposePlan": {
        const id = yield* host.askId(at)
        const input = { plan: text(step.plan) }
        yield* host.emit({ _tag: "ToolUse", id, tool: "ExitPlanMode", input })
        const decision = yield* host.ask(
          { id, tool: "ExitPlanMode", input, grants: [] },
          { cursor: at, answers: vars.answers },
        )
        if (decision._tag === "Deny") {
          yield* host.emit({ _tag: "ToolResult", id, isError: true, text: deniedText(decision) })
          return yield* playSteps(host, step.keepPlanning, [...at, "keepPlanning"], undefined, vars)
        }
        yield* host.emit({
          _tag: "ToolResult",
          id,
          isError: false,
          text: "User has approved your plan. You can now start coding.",
        })
        return yield* playSteps(host, step.approved, [...at, "approved"], undefined, vars)
      }
      case "Todos":
        yield* toolCall(
          host,
          "TodoWrite",
          {
            todos: step.items.map((item) => ({
              content: text(item.content),
              status: item.status,
              activeForm: text(item.content),
            })),
          },
          Effect.succeed({ isError: false, text: "Todos have been modified successfully." }),
        )
        return GO_ON
      case "Subagent":
        return yield* playTask(host, planOfSubagent(step, text), at, undefined, vars)
      case "Task":
        return yield* playTask(host, planOfTask(step, text), at, undefined, vars)
      case "WriteFile":
        yield* toolCall(host, "Write", { file_path: step.path, content: step.content }, (id) =>
          host.writeFile(step.path, step.content, id),
        )
        return GO_ON
      case "EditFile":
        yield* toolCall(
          host,
          "Edit",
          { file_path: step.file, old_string: step.old, new_string: step.new },
          (id) => host.editFile(step, id),
        )
        return GO_ON
      case "Git":
        yield* toolCall(
          host,
          "Bash",
          { command: ["git", ...step.args].join(" ") },
          host.git(step.args),
        )
        return GO_ON
      case "Result":
        yield* host.emit({ _tag: "Result", value: step.value })
        return GO_ON
      case "Quota": {
        const minutes = Math.max(1, Math.ceil(step.resetsInMs / 60_000))
        return stop(
          `Claude usage limit reached. Your limit resets in ${minutes} minutes.`,
          step.resetsInMs,
        )
      }
      case "Fail":
        return stop(text(step.message))
      case "WaitCue":
        yield* host.waitCue(step.cue)
        return GO_ON
      case "Background":
        return yield* playTask(host, planOfBackground(step, text), at, undefined, vars)
      case "Progress": {
        const task = vars.task
        if (task === null) return GO_ON
        const now = yield* Clock.currentTimeMillis
        const usage = { tokens: step.tokens, tools: step.tools, durationMs: now - task.startedAt }
        task.usage = usage
        yield* host.emit({
          _tag: "TaskProgressed",
          task: task.id,
          run: task.run,
          label: null,
          usage,
          lastTool: step.lastTool ?? null,
          summary: step.summary === undefined ? null : text(step.summary),
        })
        return GO_ON
      }
      case "RetryAgent":
        if (vars.task !== null) {
          yield* host.emit({
            _tag: "TaskRetrying",
            agentId: vars.task.id,
            attempt: step.attempt,
            of: step.of,
            status: step.status ?? null,
          })
        }
        return GO_ON
      case "Output":
        if (vars.task !== null) yield* host.output(vars.task.id, step.text)
        return GO_ON
      case "ToBackground":
        if (vars.task !== null) yield* host.tasks.release(vars.task.toolUse)
        return GO_ON
      case "Wait":
        yield* Effect.sleep(step.ms)
        return GO_ON
      case "Compact":
        yield* host.emit({ _tag: "Compacting", on: true, error: null })
        yield* host.pause
        yield* host.emit({ _tag: "Compacted", before: step.before, after: step.after })
        yield* host.emit({ _tag: "Compacting", on: false, error: null })
        return GO_ON
      case "Retry":
        yield* host.emit({
          _tag: "Retrying",
          attempt: step.attempt,
          of: step.of,
          inMs: step.inMs,
          status: step.status ?? null,
        })
        yield* Effect.sleep(step.inMs)
        return GO_ON
      default:
        return step satisfies never
    }
  })

/**
 * Plays the steps of a turn and says how it ended. `from` goes on from where an ask was cut by a
 * restart (that ask is asked again), with the answers given before it.
 */
export const playTurn = (
  host: EngineHost,
  steps: ReadonlyArray<Step>,
  from?: AskPlace,
): Effect.Effect<TurnEnd> =>
  Effect.map(
    playSteps(host, steps, [], from?.cursor, {
      answers: from?.answers ?? null,
      said: null,
      task: null,
    }),
    (flow): TurnEnd =>
      flow.stop
        ? {
            error: flow.error,
            ...(flow.refusedInMs === undefined ? {} : { refusedInMs: flow.refusedInMs }),
          }
        : { error: null },
  )
