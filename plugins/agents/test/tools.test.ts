import { fileURLToPath } from "node:url"
import { coreClient, pluginClient, SandboxTestApp, sandboxClient } from "@daive/sandbox/testing"
import {
  type CatalogSnapshot,
  Deny,
  NO_CHOICES,
  plan,
  type Run,
  type Session,
  type SessionEntry,
  subjectKey,
  type TargetLookup,
} from "@daive/sdk/contracts"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import { Effect, Option, Stream } from "effect"
import { type AgentDocument, AgentRpcs, DOCUMENT_VERSION } from "../src/shared/index.ts"

/**
 * Which of GitLab's operations a session of this plugin is given: a read to every session, a write
 * only to an agent that names it in its tools, and to the Author nothing but its own tools.
 */

/** A project with this plugin and the GitLab plugin, whose sandbox these tests run. */
const PROJECT = fileURLToPath(new URL("./fixtures/team", import.meta.url))

/** `team/api!42` of the GitLab sandbox's fake, as the catalog names it. */
const MERGE_REQUEST = { kind: "gitlab.merge_request", id: "1042" } as const

/** What the scripted Claude Code is told to post: one comment, on the run's merge request. */
const POST = `call gitlab_post_review ${JSON.stringify({ comments: [{ id: "1", body: "Hi." }] })}`

/** An agent on a merge request whose instructions make the scripted session post a review. */
const poster = (name: string, tools: ReadonlyArray<string>): AgentDocument => ({
  version: DOCUMENT_VERSION,
  name,
  label: name,
  description: "Posts a review.",
  instructions: POST,
  autonomy: "ask",
  inputs: [],
  bindings: [{ kind: MERGE_REQUEST.kind }],
  tools: [...tools],
})

/** The first element of `stream` that `test` accepts, within 20 s. */
const until = <A, E, R>(stream: Stream.Stream<A, E, R>, test: (a: A) => boolean) =>
  stream.pipe(
    Stream.filter(test),
    Stream.runHead,
    Effect.map(Option.getOrThrow),
    Effect.timeout("20 seconds"),
  )

/** The test `body` on the sandbox of the project, seeded `ready`, on a home of its own. */
const onReady = <A, E, R>(body: Effect.Effect<A, E, R>) =>
  body.pipe(
    Effect.provide(SandboxTestApp({ project: PROJECT, seed: "ready" })),
    Effect.scoped,
    Effect.scoped,
    Effect.provide(NodeServices.layer),
  )

/** The events of the session `id` from its start to the end of its `turns`-th turn. */
const upToTurn = (id: string, turns = 1) =>
  Effect.gen(function* () {
    const core = yield* coreClient
    let finished = 0
    const entries = yield* core.WatchSession({ id }).pipe(
      Stream.takeUntil(
        (entry: SessionEntry) => entry.event._tag === "TurnFinished" && ++finished === turns,
      ),
      Stream.runCollect,
      Effect.timeout("20 seconds"),
    )
    return [...entries].map((entry) => entry.event)
  })

/** The result of the call of Daive's tool `tool` in `events`. */
const resultOf = (events: ReadonlyArray<SessionEntry["event"]>, tool: string) => {
  const use = events.find(
    (event) => event._tag === "ToolUse" && event.tool === `mcp__daive__${tool}`,
  )
  const result = events.find(
    (event) => event._tag === "ToolResult" && use?._tag === "ToolUse" && event.id === use.id,
  )
  return result?._tag === "ToolResult" ? result : undefined
}

/** Saves `document`, then launches it on `team/api!42` as the launch dialog does: its run. */
const launched = (document: AgentDocument) =>
  Effect.gen(function* () {
    const core = yield* coreClient
    const agents = yield* pluginClient("agents", AgentRpcs)
    yield* agents.SaveAgent({ document, previous: null, base: null })
    const subject = { kind: "agent", name: document.name }
    const snapshot = yield* until(core.WatchCatalog(), (it: CatalogSnapshot) =>
      it.launchables.some((one) => subjectKey(one.subject) === subjectKey(subject)),
    )
    const launchable = snapshot.launchables.find(
      (one) => subjectKey(one.subject) === subjectKey(subject),
    )
    if (launchable === undefined) return yield* Effect.die("the agent is not launchable")
    const found = yield* until(
      core.WatchTargets({ refs: [MERGE_REQUEST] }),
      (all: ReadonlyArray<TargetLookup>) => all.every((one) => one._tag === "Found"),
    )
    const planned = plan({
      launchable,
      targets: found.flatMap((one) => (one._tag === "Found" ? [one.snapshot] : [])),
      kinds: snapshot.targetKinds,
      workspaces: yield* until(core.WatchWorkspaces(), (all) => all.length > 0),
      reads: {},
      choices: NO_CHOICES,
    })
    if (planned.request === null) return yield* Effect.die(JSON.stringify(planned.needs))
    const { run } = yield* core.Launch({ request: planned.request })
    const started = yield* until(
      core.WatchRun({ id: run.id }),
      (one: Run) => one.sessions.length > 0,
    )
    return { run: run.id, session: started.sessions[0] ?? "" }
  })

describe("GitLab's operations in the sessions of the agents plugin", () => {
  it.live(
    "the Author gets its own tools and none of GitLab's, not even a read",
    () =>
      onReady(
        Effect.gen(function* () {
          const core = yield* coreClient
          const agents = yield* pluginClient("agents", AgentRpcs)
          yield* until(core.WatchCatalog(), (it: CatalogSnapshot) =>
            it.operations.some((one) => one.id === "gitlab.post_review"),
          )
          const { session } = yield* agents.OpenAuthor({ agent: null, title: "Create with Claude" })
          const calls = [
            "call agents_list_agents {}",
            'call gitlab_read_merge_request {"target":"team/api!42"}',
            `call gitlab_post_review ${JSON.stringify({
              target: "team/api!42",
              comments: [{ id: "1", body: "Hi." }],
            })}`,
          ]
          let events: ReadonlyArray<SessionEntry["event"]> = []
          for (const [index, text] of calls.entries()) {
            yield* core.SendToSession({ id: session, text })
            events = yield* upToTurn(session, index + 1)
          }
          // Its own tool works; GitLab's are not there at all.
          assert.isFalse(resultOf(events, "agents_list_agents")?.isError)
          assert.include(
            resultOf(events, "gitlab_read_merge_request")?.text ?? "",
            "No tool gitlab_read_merge_request",
          )
          assert.include(
            resultOf(events, "gitlab_post_review")?.text ?? "",
            "No tool gitlab_post_review",
          )
          const sessions = yield* until(core.WatchSessions(), (all: ReadonlyArray<Session>) =>
            all.some((one) => one.id === session),
          )
          assert.deepStrictEqual(sessions.find((one) => one.id === session)?.pending, [])
        }),
      ),
    60_000,
  )

  it.live(
    "an agent that does not name post_review cannot call it; one that names it can, and is asked",
    () =>
      onReady(
        Effect.gen(function* () {
          const core = yield* coreClient
          const sandbox = yield* sandboxClient

          // Without it in its tools: the tool is not there, nothing is asked, nothing leaves.
          const without = yield* launched(poster("reads-only", ["gitlab.read_merge_request"]))
          const events = yield* upToTurn(without.session)
          assert.include(
            resultOf(events, "gitlab_post_review")?.text ?? "",
            "No tool gitlab_post_review",
          )
          yield* until(
            core.WatchRun({ id: without.run }),
            (one: Run) => one.status === "succeeded" || one.status === "failed",
          )
          assert.deepStrictEqual(yield* sandbox.ListFakeWrites({ plugin: "gitlab" }), [])

          // With it: given, and it asks me before anything leaves.
          const named = yield* launched(
            poster("posts", ["gitlab.read_merge_request", "gitlab.post_review"]),
          )
          const sessions = yield* until(core.WatchSessions(), (all: ReadonlyArray<Session>) =>
            all.some((one) => one.id === named.session && one.pending.length > 0),
          )
          const asked = sessions.find((one) => one.id === named.session)?.pending[0]
          assert.strictEqual(asked?.tool, "mcp__daive__gitlab_post_review")
          assert.strictEqual(asked?.preview?.operation, "gitlab.post_review")
          yield* core.AnswerPermission({
            id: named.session,
            requestId: asked?.id ?? "",
            decision: new Deny({ reason: "" }),
          })
          yield* until(
            core.WatchRun({ id: named.run }),
            (one: Run) => one.status === "succeeded" || one.status === "failed",
          )
          assert.deepStrictEqual(yield* sandbox.ListFakeWrites({ plugin: "gitlab" }), [])
        }),
      ),
    60_000,
  )
})
