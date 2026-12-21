import { homedir, tmpdir } from "node:os"
import {
  createSdkMcpServer,
  getSessionMessages,
  getSubagentMessages,
  listSessions,
  query,
  type SDKUserMessage,
  tool as sdkTool,
} from "@anthropic-ai/claude-agent-sdk"
import { PastSession, type SessionEvent } from "@daive/sdk/contracts"
import { ChildEnv } from "@daive/sdk/server"
import { type Cause, Effect, Layer, Queue, Stream } from "effect"
import { AppInfo, claudeFolderOf } from "../../platform/index.ts"
import {
  type BoundTool,
  ClaudeCode,
  ClaudeCodeError,
  type Conversation,
  type ConversationEvent,
} from "../ports/ClaudeCode.ts"
import { readOutputFile } from "./outputFile.ts"
import {
  DraftBlocks,
  eventsOf,
  modeInEffectOf,
  optionsOf,
  quotaOf,
  RefusalSignals,
  refusalLineOf,
  slashCommandsOf,
  TOOLS_SERVER,
  taskOutputOf,
  toolAnswerOf,
  transcriptEventsOf,
  unreadOf,
  userMessageOf,
} from "./sdkTranslation.ts"
import { moveTranscript } from "./transcripts.ts"
import { withTurnSpans } from "./turnSpans.ts"
import { zodShapeOf } from "./zodShape.ts"

/**
 * The real `ClaudeCode`: the one module that talks to Claude Code, through the
 * Claude Agent SDK. Each process gets the allow-listed environment of `ChildEnv.forClaudeCode`,
 * never the server's. What it says to the SDK and reads of it is translated by `sdkTranslation.ts`.
 */

const claudeCodeErrorOf = (cause: unknown) =>
  new ClaudeCodeError({ message: cause instanceof Error ? cause.message : String(cause) })

/** How long the list of a process's slash commands is waited for, once it started. */
const COMMANDS_TIMEOUT_SECONDS = 10

/** The server of Daive's `tools` in a process: each served as `toolAnswerOf` answers it. */
const toolsServerOf = (tools: ReadonlyArray<BoundTool>) =>
  createSdkMcpServer({
    name: TOOLS_SERVER,
    tools: tools.map((tool) =>
      sdkTool(tool.name, tool.description, zodShapeOf(tool.parameters), toolAnswerOf(tool)),
    ),
    alwaysLoad: true,
  })

/** A prompt that never sends anything: the process starts, answers what it is asked, no more. */
const silence: AsyncIterable<never> = {
  async *[Symbol.asyncIterator]() {
    await new Promise<never>(() => {})
  },
}

const QUOTA_TIMEOUT_SECONDS = 30

/**
 * The real Claude Code of this machine, run with `ChildEnv.forClaudeCode`. It serves the real app
 * alone: built in any other mode (a sandbox, a test), it stops there, before any process of Claude
 * Code could start. One file composes it (`app/RealAdapters.ts`), for the real entry point.
 */
export const ClaudeCodeSdk = {
  layer: Layer.effect(
    ClaudeCode,
    Effect.gen(function* () {
      const { mode } = yield* AppInfo
      if (mode !== "production") {
        return yield* Effect.die(
          new Error(
            `The real Claude Code serves the real Daive only, and this one runs in ${mode} mode: a sandbox and a test take the scripted one.`,
          ),
        )
      }
      const childEnv = yield* ChildEnv
      return ClaudeCode.of({
        open: Effect.fn("sessions.ClaudeCode.open")(function* (request) {
          const inbox = yield* Queue.unbounded<SDKUserMessage, Cause.Done>()
          const closing = new AbortController()
          // Its prompt stays open: each message sent is read from the inbox, in order.
          const prompt: AsyncIterable<SDKUserMessage> = {
            async *[Symbol.asyncIterator]() {
              yield* Stream.toAsyncIterable(Stream.fromQueue(inbox))
            },
          }
          const claude = yield* Effect.try({
            try: () =>
              query({
                prompt,
                options: optionsOf(request, childEnv.forClaudeCode, closing.signal, toolsServerOf),
              }),
            catch: claudeCodeErrorOf,
          }).pipe(
            // The process's start, with what is technical only: never the prompt or a path.
            Effect.withSpan("sessions.ClaudeCode.start", {
              kind: "client",
              attributes: {
                "process.command": "claude",
                "session.resumed": request.resume,
              },
            }),
          )
          yield* Effect.addFinalizer(() =>
            Effect.sync(() => {
              // What the process still asks is denied, it is sent no more, and it is closed.
              closing.abort()
              Queue.endUnsafe(inbox)
              claude.close()
            }),
          )
          const drafts = new DraftBlocks()
          const refusals = new RefusalSignals()
          // What Daive does not read, journaled once per kind and process, without its content.
          const unread = new Set<string>()
          const control = (run: () => Promise<unknown>) =>
            Effect.asVoid(Effect.tryPromise({ try: run, catch: claudeCodeErrorOf }))
          // Once the process started: the slash commands it can run (none told when it fails).
          const commands = Effect.tryPromise({
            try: () => claude.supportedCommands(),
            catch: claudeCodeErrorOf,
          }).pipe(
            Effect.timeout(`${COMMANDS_TIMEOUT_SECONDS} seconds`),
            Effect.match({
              onFailure: (): ReadonlyArray<ConversationEvent> => [],
              onSuccess: (list): ReadonlyArray<ConversationEvent> => [slashCommandsOf(list)],
            }),
          )
          return yield* withTurnSpans({
            events: Stream.fromAsyncIterable(claude, claudeCodeErrorOf).pipe(
              Stream.mapEffect((sent) => {
                const events = eventsOf(sent, drafts, refusals)
                const refusal = refusalLineOf(sent, refusals, events)
                // One line per refusal: what tells what the real Claude Code sends then.
                const told =
                  refusal === null
                    ? Effect.void
                    : Effect.annotateLogs(
                        Effect.logInfo("Claude Code refused a turn for want of quota"),
                        refusal,
                      )
                const kind = unreadOf(sent)
                const ignored =
                  kind === null || unread.has(kind)
                    ? Effect.void
                    : Effect.suspend(() => {
                        unread.add(kind)
                        return Effect.annotateLogs(
                          Effect.logDebug("Claude Code told something Daive does not read"),
                          { kind },
                        )
                      })
                return Effect.andThen(
                  Effect.andThen(told, ignored),
                  sent.type === "system" && sent.subtype === "init"
                    ? Effect.map(commands, (more) => [...events, ...more])
                    : Effect.succeed(events),
                )
              }),
              Stream.flattenIterable,
            ),
            send: (text) => Effect.asVoid(Queue.offer(inbox, userMessageOf(text))),
            interrupt: control(() => claude.interrupt()),
            stopTask: (task) => control(() => claude.stopTask(task)),
            background: (toolUse) =>
              Effect.tryPromise({
                try: () => claude.backgroundTasks(toolUse),
                catch: claudeCodeErrorOf,
              }),
            taskOutput: (task) =>
              // Its method is not in the SDK's types: asked only where it is there, and read with
              // care. An answer that is none, or a refusal of the process, leaves the file.
              Effect.tryPromise({
                try: async () => {
                  const ask: unknown = Reflect.get(claude, "getTaskOutput")
                  if (typeof ask !== "function") return null
                  return taskOutputOf(await Reflect.apply(ask, claude, [task]))
                },
                catch: claudeCodeErrorOf,
              }).pipe(Effect.catch(() => Effect.succeed(null))),
            configure: (options) =>
              Effect.gen(function* () {
                if (options.model !== undefined) {
                  const model = options.model
                  yield* control(() => claude.setModel(model ?? undefined))
                }
                if (options.effort !== undefined) {
                  const effortLevel = options.effort
                  yield* control(() => claude.applyFlagSettings({ effortLevel }))
                }
                const asked = options.permissionMode
                if (asked === undefined) return undefined
                const answer = yield* Effect.tryPromise({
                  try: () => claude.setPermissionMode(asked),
                  catch: claudeCodeErrorOf,
                })
                return modeInEffectOf(answer, asked)
              }),
            // The definition Claude Code runs under each name: Daive's, or one of the same name.
            agents: Effect.tryPromise({
              try: () => claude.supportedAgents(),
              catch: claudeCodeErrorOf,
            }).pipe(
              Effect.map((agents) =>
                agents.map(({ name, description }) => ({ name, description })),
              ),
            ),
          } satisfies Conversation)
        }),
        pastSessions: Effect.fn("sessions.ClaudeCode.pastSessions")((limit) =>
          Effect.tryPromise({ try: () => listSessions({ limit }), catch: claudeCodeErrorOf }).pipe(
            Effect.map((sessions) => sessions.map(pastSessionOf)),
          ),
        ),
        pastSession: Effect.fn("sessions.ClaudeCode.pastSession")((id) =>
          // Across every project: the SDK finds one by id only when given its folder.
          Effect.tryPromise({ try: () => listSessions(), catch: claudeCodeErrorOf }).pipe(
            Effect.map((sessions) => {
              const found = sessions.find((session) => session.sessionId === id)
              return found === undefined ? null : pastSessionOf(found)
            }),
          ),
        ),
        // Asked to a process that receives no prompt and loads none of my settings, hooks, plugins or
        // MCP servers, closed once it answered.
        quota: Effect.acquireUseRelease(
          Effect.try({
            try: () =>
              query({
                prompt: silence,
                options: {
                  cwd: homedir(),
                  env: { ...childEnv.forClaudeCode, ENABLE_CLAUDEAI_MCP_SERVERS: "false" },
                  settingSources: [],
                  strictMcpConfig: true,
                  tools: [],
                  persistSession: false,
                },
              }),
            catch: claudeCodeErrorOf,
          }),
          (claude) =>
            Effect.tryPromise({
              // Experimental in the SDK: its answer may change with it, which the typecheck tells.
              try: () =>
                claude.usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET({
                  skipBehaviors: true,
                }),
              catch: claudeCodeErrorOf,
            }),
          (claude) => Effect.sync(() => claude.close()),
        ).pipe(
          Effect.timeoutOrElse({
            duration: `${QUOTA_TIMEOUT_SECONDS} seconds`,
            orElse: () =>
              Effect.fail(
                new ClaudeCodeError({
                  message: `Claude Code did not tell its quota within ${QUOTA_TIMEOUT_SECONDS} seconds.`,
                }),
              ),
          }),
          Effect.map(quotaOf),
        ),
        transcript: Effect.fn("sessions.ClaudeCode.transcript")((id, cwd) =>
          Effect.tryPromise({
            try: () => getSessionMessages(id, { dir: cwd }),
            catch: claudeCodeErrorOf,
          }).pipe(
            Effect.map((messages) =>
              messages.flatMap(
                (message): ReadonlyArray<SessionEvent> =>
                  message.parent_tool_use_id !== null ? [] : transcriptEventsOf(message),
              ),
            ),
          ),
        ),
        // The subagent's own file: its every message is its own, none of the conversation's.
        thread: Effect.fn("sessions.ClaudeCode.thread")((session, cwd, task) =>
          Effect.tryPromise({
            try: () => getSubagentMessages(session, task, { dir: cwd }),
            catch: claudeCodeErrorOf,
          }).pipe(
            Effect.map((messages) =>
              messages.length === 0
                ? null
                : messages.flatMap((message) => transcriptEventsOf(message)),
            ),
          ),
        ),
        // Claude Code's own temporary files and its folder: nothing else is read, whatever a report says.
        outputFile: Effect.fn("sessions.ClaudeCode.outputFile")((path) => {
          const folder = claudeFolderOf(childEnv.forClaudeCode)
          return Effect.tryPromise({
            try: () => readOutputFile(path, folder === null ? [tmpdir()] : [tmpdir(), folder]),
            catch: claudeCodeErrorOf,
          }).pipe(
            Effect.map((read) =>
              read === null || read === "refused"
                ? read
                : { output: read.output, totalBytes: read.totalBytes, truncated: read.truncated },
            ),
          )
        }),
        relocate: Effect.fn("sessions.ClaudeCode.relocate")((id, from, to) => {
          const folder = claudeFolderOf(childEnv.forClaudeCode)
          return folder === null
            ? Effect.fail(
                new ClaudeCodeError({
                  message: "Claude Code's environment names no folder of its own.",
                }),
              )
            : Effect.tryPromise({
                try: () => moveTranscript(folder, id, from, to),
                catch: claudeCodeErrorOf,
              })
        }),
      })
    }),
  ),
}

const pastSessionOf = (session: Awaited<ReturnType<typeof listSessions>>[number]) =>
  new PastSession({
    id: session.sessionId,
    title: session.customTitle ?? session.summary,
    name: session.customTitle ?? null,
    cwd: session.cwd ?? null,
    gitBranch: session.gitBranch ?? null,
    lastModified: session.lastModified,
  })
