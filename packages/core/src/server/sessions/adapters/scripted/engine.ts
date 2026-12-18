/**
 * The interpreter of the scripted Claude Code: it plays the steps of a
 * conversation's turn against a host and does no I/O of its own. The host (`ScriptedClaudeCode.ts`)
 * shows what is played, asks the person, calls Daive's tools, writes files, runs git, waits for cues
 * and keeps where a turn stands, so that an ask cut by a restart is asked again.
 */
import type { PermissionDecision } from "@daive/sdk/contracts"
import type { ConversationQuestion, ScriptedConversation, Step } from "@daive/sdk/sandbox"
import { Effect } from "effect"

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
    }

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

/** What the interpreter needs of the world. Each call is what Claude Code would do. */
export interface EngineHost {
  /** The pause before each step (the pace); nothing at pace 0. */
  readonly pause: Effect.Effect<void>
  /** The pause between two drafts of a block; `null`: blocks come whole, without drafts. */
  readonly draftPause: Effect.Effect<void> | null
  readonly emit: (played: Played) => Effect.Effect<void>
  readonly ask: (ask: AskSpec, place: AskPlace) => Effect.Effect<PermissionDecision>
  /** Calls a tool Daive gave the session, by its name (`todo_add`), for the `tool_use` `id`. */
  readonly callDaive: (tool: string, input: unknown, id: string) => Effect.Effect<Outcome>
  /** Writes a file under the session's folder. */
  readonly writeFile: (path: string, content: string) => Effect.Effect<Outcome>
  readonly git: (args: ReadonlyArray<string>) => Effect.Effect<Outcome>
  /** Holds until the cue happens (`Happen`). */
  readonly waitCue: (cue: string) => Effect.Effect<void>
  /**
   * Starts a task in the background, which runs until the cue happens; then Claude Code answers by
   * itself with `then`, a turn of its own. Gives at once.
   */
  readonly background: (cue: string, then: ReadonlyArray<Step>) => Effect.Effect<void>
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

/** The prefix under which the model sees Daive's tools. */
export const DAIVE_TOOL_PREFIX = "mcp__daive__"

/** `text` with the answers given so far where it says `{answers}`. */
export const withAnswers = (text: string, answers: string | null = null): string =>
  text.replaceAll("{answers}", answers ?? "")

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

/**
 * The conversation made for a session by what opened it: the action of its run (`plays.action`),
 * else the plugin and kind of its origin (`plays.origin`).
 */
export const openedConversationOf = (
  conversations: Iterable<AnyConversation>,
  request: {
    readonly action?: string | undefined
    readonly origin?: { readonly plugin: string; readonly kind: string } | undefined
  },
): string | undefined => {
  const all = [...conversations]
  const plays = (one: AnyConversation) => ("plays" in one ? one.plays : undefined)
  const { action, origin } = request
  return (
    (action === undefined ? undefined : all.find((one) => plays(one)?.action === action)?.id) ??
    (origin === undefined
      ? undefined
      : all.find(
          (one) =>
            plays(one)?.origin?.plugin === origin.plugin &&
            plays(one)?.origin?.kind === origin.kind,
        )?.id)
  )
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
  /** Inside a subagent: what it says, given back as its result instead of shown. */
  readonly said: Array<string> | null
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
          return yield* into("steps", step.steps)
        default:
          return GO_ON
      }
    }

    yield* host.pause
    const text = (value: string) => withAnswers(value, vars.answers)

    switch (step._tag) {
      case "Say": {
        if (vars.said !== null) {
          vars.said.push(text(step.text))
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
      case "Tool":
        yield* toolCall(
          host,
          step.tool,
          step.input,
          Effect.succeed({
            isError: step.isError ?? false,
            text: resultText(step.result, vars.answers),
          }),
        )
        return GO_ON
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
      case "Subagent": {
        const description = text(step.description)
        const id = yield* host.toolId
        yield* host.emit({
          _tag: "ToolUse",
          id,
          tool: "Task",
          input: { description, prompt: description, subagent_type: "general-purpose" },
        })
        const said: Array<string> = []
        // As a real Claude Code's: what the subagent does stays out of the conversation (the SDK
        // adapter drops what has a parent call); its calls still run, and it may still ask.
        const within: EngineHost = {
          ...host,
          emit: (played) => (played._tag === "Result" ? host.emit(played) : Effect.void),
        }
        const flow = yield* playSteps(within, step.steps, [...at, "steps"], undefined, {
          answers: vars.answers,
          said,
        })
        yield* host.emit({
          _tag: "ToolResult",
          id,
          isError: flow.stop && flow.error !== null,
          text: said.length > 0 ? said.join("\n\n") : "Done.",
        })
        return flow
      }
      case "WriteFile":
        yield* toolCall(
          host,
          "Write",
          { file_path: step.path, content: step.content },
          host.writeFile(step.path, step.content),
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
      case "Background": {
        const command = text(step.command)
        yield* toolCall(host, "Bash", { command, run_in_background: true }, (id) =>
          Effect.as(host.background(step.cue, step.then), {
            isError: false,
            text: `Command running in background with ID: ${id}.`,
          }),
        )
        return GO_ON
      }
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
    playSteps(host, steps, [], from?.cursor, { answers: from?.answers ?? null, said: null }),
    (flow): TurnEnd =>
      flow.stop
        ? {
            error: flow.error,
            ...(flow.refusedInMs === undefined ? {} : { refusedInMs: flow.refusedInMs }),
          }
        : { error: null },
  )
