/** What the tools' tests run on: the sandbox of `fixtures/team`, seeded `ready`, and what they read. */
import { fileURLToPath } from "node:url"
import {
  coreClient,
  pluginClient,
  SandboxScripted,
  SandboxTestApp,
  until,
} from "@daive/sandbox/testing"
import type {
  PermissionDecision,
  Run,
  Session,
  SessionEntry,
  Workspace,
} from "@daive/sdk/contracts"
import { NodeServices } from "@effect/platform-node"
import { Effect, Schema, Stream } from "effect"
import { type ToolEntry, ToolsPlugin, type ToolsState } from "../../src/shared/index.ts"

const PROJECT = fileURLToPath(new URL("./team", import.meta.url))

/** The test `body` on the sandbox of the fixture, seeded `seed`, on a home of its own. */
export const onSandbox = <A, E, R>(body: Effect.Effect<A, E, R>, seed = "ready") =>
  body.pipe(
    Effect.provide(SandboxTestApp({ project: PROJECT, seed })),
    Effect.scoped,
    Effect.scoped,
    Effect.provide(NodeServices.layer),
  )

/** My tools and my scripts, once `ok` holds of them. */
export const toolsWhen = (ok: (state: ToolsState) => boolean) =>
  Effect.gen(function* () {
    const tools = yield* pluginClient(ToolsPlugin)
    return yield* until(tools.WatchTools(), ok)
  })

/** The tool `name`, once `ok` holds of it. */
export const toolWhen = (name: string, ok: (tool: ToolEntry) => boolean = () => true) =>
  Effect.gen(function* () {
    const held = (state: ToolsState) => state.tools.find((one) => one.name === name && ok(one))
    const found = held(yield* toolsWhen((state) => held(state) !== undefined))
    return found ?? (yield* Effect.die(`no tool ${name}`))
  })

/** A session of mine in the workspace `api`, which has no message yet. */
export const openSession = Effect.gen(function* () {
  const core = yield* coreClient
  const all = yield* until(core.WatchWorkspaces(), (list: ReadonlyArray<Workspace>) =>
    list.some((one) => one.name === "api"),
  )
  const workspace = all.find((one) => one.name === "api")?.id ?? ""
  return (yield* core.CreateSession({ workspace })).id
})

/** Has Claude call the tool `tool` with `input` in the session `id`. */
export const callTool = (id: string, tool: string, input: Readonly<Record<string, unknown>> = {}) =>
  Effect.flatMap(coreClient, (core) =>
    core.SendToSession({ id, text: `call mcp_tools_${tool} ${JSON.stringify(input)}` }),
  )

/** What the last call of the session `id` was answered, once `turns` of its turns ended. */
export const answered = (id: string, turns = 1) =>
  Effect.gen(function* () {
    const core = yield* coreClient
    let finished = 0
    const entries = yield* core.WatchSession({ id }).pipe(
      Stream.takeUntil(
        ({ event }: SessionEntry) => event._tag === "TurnFinished" && ++finished === turns,
      ),
      Stream.runCollect,
      Effect.timeout("60 seconds"),
    )
    const last = [...entries]
      .flatMap(({ event }) => (event._tag === "ToolResult" ? [event] : []))
      .at(-1)
    return last ?? (yield* Effect.die("no tool result"))
  })

/** What the session `id` asks me, once it does. */
export const askedBy = (id: string) =>
  Effect.gen(function* () {
    const core = yield* coreClient
    const sessions = yield* until(core.WatchSessions(), (all: ReadonlyArray<Session>) =>
      all.some((one) => one.id === id && one.pending.length > 0),
    )
    const asked = sessions.find((one) => one.id === id)?.pending[0]
    return asked ?? (yield* Effect.die("nothing was asked"))
  })

export const answer = (id: string, requestId: string, decision: PermissionDecision) =>
  Effect.flatMap(coreClient, (core) => core.AnswerPermission({ id, requestId, decision }))

/** The runs the calls of the session `id` launched, now. */
export const runsOf = (id: string) =>
  Effect.gen(function* () {
    const core = yield* coreClient
    const runs = yield* until(core.WatchRuns({ limit: 50 }), () => true)
    return runs.filter((run) => run.launchedBy._tag === "Session" && run.launchedBy.session === id)
  })

export const runWhen = (id: string, ok: (run: Run) => boolean) =>
  Effect.flatMap(coreClient, (core) => until(core.WatchRun({ id }), ok))

/** What Claude Code was given of Daive's tools, in the last process of the session `id`. */
export const givenTo = (id: string) =>
  Effect.gen(function* () {
    const hub = yield* SandboxScripted
    const process = hub.opened.findLast((one) => one.sessionId === id)
    return new Map(
      (process?.tools ?? []).map((tool) => [
        tool.name,
        {
          description: tool.description,
          schema: Schema.toJsonSchemaDocument(tool.parameters ?? Schema.Struct({})).schema,
        },
      ]),
    )
  })
