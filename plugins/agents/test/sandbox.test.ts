import { existsSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { coreClient, pluginClient, SandboxTestApp, sandboxClient } from "@daive/sandbox/testing"
import {
  Allow,
  type CatalogSnapshot,
  CORE_SOURCE,
  Deny,
  type Firing,
  isTextKey,
  NO_CHOICES,
  type PermissionDecision,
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
import sandbox, {
  FIX_THE_PIPELINE,
  FIX_THE_PIPELINE_COMMENT,
  seededAgents,
} from "../src/sandbox/index.ts"
import { AgentRpcs, agentIssues, environmentIssues } from "../src/shared/index.ts"

/** A project with this plugin and the GitLab plugin, whose sandbox these tests run. */
const PROJECT = fileURLToPath(new URL("./fixtures/team", import.meta.url))

/** `team/api!42` of the GitLab sandbox's fake, as the catalog names it. */
const MERGE_REQUEST = { kind: "gitlab.merge_request", id: "1042" } as const

const FIX = { kind: "agent", name: FIX_THE_PIPELINE.name } as const

/** The first element of `stream` that `test` accepts, within 20 s. */
const until = <A, E, R>(stream: Stream.Stream<A, E, R>, test: (a: A) => boolean) =>
  stream.pipe(
    Stream.filter(test),
    Stream.runHead,
    Effect.map(Option.getOrThrow),
    Effect.timeout("20 seconds"),
  )

const ended = (run: Run) => run.status === "succeeded" || run.status === "failed"

/** The test `body` on the sandbox of the project, seeded `ready`, on a home of its own. */
const onReady = <A, E, R>(body: Effect.Effect<A, E, R>) =>
  body.pipe(
    Effect.provide(SandboxTestApp({ project: PROJECT, seed: "ready" })),
    Effect.scoped,
    Effect.scoped,
    Effect.provide(NodeServices.layer),
  )

/** `team/api!42`, once the store read it: the GitLab plugin's first read has ended. */
const mergeRequestRead = Effect.gen(function* () {
  const core = yield* coreClient
  return yield* until(
    core.WatchTargets({ refs: [MERGE_REQUEST] }),
    (all: ReadonlyArray<TargetLookup>) => all.every((one) => one._tag === "Found"),
  )
})

/** Launches « Fix the pipeline » on `team/api!42`, as the launch dialog does: its run. */
/**
 * The catalog once it offers « Fix the pipeline »: the agents plugin reads the agent the seed
 * wrote when it next looks at its folder, which may come after the sandbox started.
 */
const fixOffered = Effect.gen(function* () {
  const core = yield* coreClient
  return yield* until(core.WatchCatalog(), (it: CatalogSnapshot) =>
    it.launchables.some((one) => subjectKey(one.subject) === subjectKey(FIX)),
  )
})

const launchFix = Effect.gen(function* () {
  const core = yield* coreClient
  const snapshot = yield* fixOffered
  const launchable = snapshot.launchables.find((one) => subjectKey(one.subject) === subjectKey(FIX))
  if (launchable === undefined) return yield* Effect.die("the agent is not launchable")
  const found = yield* mergeRequestRead
  const planned = plan({
    launchable,
    targets: found.flatMap((one) => (one._tag === "Found" ? [one.snapshot] : [])),
    kinds: snapshot.targetKinds,
    workspaces: yield* until(core.WatchWorkspaces(), (all) => all.length > 0),
    reads: {},
    choices: NO_CHOICES,
  })
  if (planned.request === null) return yield* Effect.die(JSON.stringify(planned.needs))
  return (yield* core.Launch({ request: planned.request })).run
})

/**
 * Follows the run `id` to its session's ask to post, answers it with `decision`, then waits for
 * the run to end: the ask, the run as it ended and what its session said.
 */
const answerThePost = (id: string, decision: PermissionDecision) =>
  Effect.gen(function* () {
    const core = yield* coreClient
    const started = yield* until(core.WatchRun({ id }), (run: Run) => run.sessions.length > 0)
    const session = started.sessions[0] ?? ""
    const sessions = yield* until(core.WatchSessions(), (all: ReadonlyArray<Session>) =>
      all.some((one) => one.id === session && one.pending.length > 0),
    )
    const asked = sessions.find((one) => one.id === session)?.pending[0]
    if (asked === undefined) return yield* Effect.die("nothing was asked")
    yield* core.AnswerPermission({ id: session, requestId: asked.id, decision })
    const done = yield* until(core.WatchRun({ id }), ended)
    const entries = yield* core.WatchSession({ id: session }).pipe(
      Stream.takeUntil((entry: SessionEntry) => entry.event._tag === "TurnFinished"),
      Stream.runCollect,
      Effect.timeout("20 seconds"),
    )
    return { asked, done, events: [...entries].map((entry) => entry.event) }
  })

/** The result of the call of `tool` in `events`, a tool of Daive. */
const resultOf = (events: ReadonlyArray<SessionEntry["event"]>, tool: string) => {
  const use = events.find(
    (event) => event._tag === "ToolUse" && event.tool === `mcp__daive__${tool}`,
  )
  const result = events.find(
    (event) => event._tag === "ToolResult" && use?._tag === "ToolUse" && event.id === use.id,
  )
  return result?._tag === "ToolResult" ? result : undefined
}

describe("the agents plugin in the sandbox", () => {
  it("seeds agents with no problem, each played by a conversation that ends with a verdict", () => {
    const agents = seededAgents()
    assert.deepStrictEqual(
      agents.map((one) => one.name),
      ["fix-the-pipeline", "review"],
    )
    for (const agent of agents) {
      assert.deepStrictEqual(agentIssues(agent), [], agent.name)
      const played = (sandbox.conversations ?? []).find(
        (one) => one.plays?.action === `agent:${agent.name}`,
      )
      assert.strictEqual(played?.turns.at(-1)?.at(-1)?._tag, "Result", agent.name)
    }
    // The review copied from its template, in English, as the person would have copied it.
    assert.strictEqual(agents[1]?.label, "Review a merge request")
    assert.strictEqual(agents[1]?.template, "review")
  })

  it.live(
    "writes `ready`'s agents in my agents, which the GitLab plugin's catalog runs as they are",
    () =>
      onReady(
        Effect.gen(function* () {
          const agents = yield* pluginClient("agents", AgentRpcs)
          const core = yield* coreClient
          const { home } = yield* (yield* sandboxClient).ListSandboxInfo()
          const listed = yield* until(agents.WatchAgents(), (all) => all.length === 2)
          assert.deepStrictEqual(
            listed.map((one) => [one.name, one.issues.length]),
            [
              ["fix-the-pipeline", 0],
              ["review", 0],
            ],
          )
          // Under the sandbox's home, never in the project.
          assert.isTrue(existsSync(join(home, "authored", "agents", "fix-the-pipeline.json")))
          assert.isFalse(existsSync(join(PROJECT, "agents")))
          // Everything they name, this project's plugins bring.
          const snapshot = yield* until(core.WatchCatalog(), (it: CatalogSnapshot) =>
            it.operations.some((one) => one.id === "gitlab.post_review"),
          )
          for (const agent of seededAgents()) {
            assert.deepStrictEqual(environmentIssues(agent, snapshot), [], agent.name)
          }
        }),
      ),
    60_000,
  )

  it.live(
    "plays « Fix the pipeline » on a merge request: it reads it, then its review asks me, and only my yes posts it",
    () =>
      onReady(
        Effect.gen(function* () {
          const sandbox = yield* sandboxClient

          // Denied: the run ends all the same, and the fake GitLab took nothing.
          const denied = yield* answerThePost(
            (yield* launchFix).id,
            new Deny({ reason: "Not now." }),
          )
          // The card shows the operation, its merge request and the comment exactly as it leaves.
          assert.strictEqual(denied.asked.tool, "mcp__daive__gitlab_post_review")
          assert.strictEqual(denied.asked.preview?.operation, "gitlab.post_review")
          assert.deepStrictEqual(denied.asked.preview?.target, {
            ...MERGE_REQUEST,
            label: "team/api!42",
          })
          assert.strictEqual(denied.asked.preview?.text, FIX_THE_PIPELINE_COMMENT)
          // A write is never "always allowed".
          assert.deepStrictEqual(denied.asked.grants ?? [], [])
          assert.strictEqual(denied.done.status, "succeeded")
          assert.strictEqual(denied.done.result?.verdict, "ok")
          // It read its merge request from the fake GitLab, for real.
          const read = resultOf(denied.events, "gitlab_read_merge_request")
          assert.isFalse(read?.isError)
          assert.include(read?.text ?? "", "team/api!42")
          assert.isTrue(resultOf(denied.events, "gitlab_post_review")?.isError)
          assert.deepStrictEqual(yield* sandbox.ListFakeWrites({ plugin: "gitlab" }), [])

          // Allowed: the one comment shown, recorded once.
          const allowed = yield* answerThePost((yield* launchFix).id, new Allow({ always: false }))
          assert.strictEqual(allowed.asked.preview?.text, FIX_THE_PIPELINE_COMMENT)
          assert.strictEqual(allowed.done.status, "succeeded")
          assert.isFalse(resultOf(allowed.events, "gitlab_post_review")?.isError)
          const writes = yield* sandbox.ListFakeWrites({ plugin: "gitlab" })
          assert.deepStrictEqual(
            writes.map((one) => [one.kind, one.entity, one.body]),
            [["merge_request.discussion", MERGE_REQUEST, { body: FIX_THE_PIPELINE_COMMENT }]],
          )
        }),
      ),
    60_000,
  )

  it.live(
    "runs « Fix the pipeline » when a pipeline fails, once I give my go-ahead to the automation",
    () =>
      onReady(
        Effect.gen(function* () {
          const core = yield* coreClient
          const sandbox = yield* sandboxClient
          yield* mergeRequestRead
          yield* fixOffered
          // A rule of mine, saved on the Automations page: a new one asks first.
          const rule = yield* core.SaveRule({
            rule: {
              id: "fix-failed-pipelines",
              name: "Fix failed pipelines",
              enabled: true,
              on: ["gitlab.merge_request.pipelineFailed"],
              where: {},
              subject: FIX,
              inputs: {},
              mode: "queue",
            },
          })
          assert.strictEqual(rule.owner, CORE_SOURCE)

          yield* sandbox.Happen({ cue: "pipeline-fails" })
          const isOurs = (one: Firing) => one.owner === CORE_SOURCE && one.rule === rule.id
          const waiting = yield* until(core.WatchAutomations(), (view) =>
            view.firings.some((one) => isOurs(one) && one.status === "queued"),
          )
          const firing = waiting.firings.find(isOurs)
          assert.deepStrictEqual(firing?.target, MERGE_REQUEST)
          assert.deepStrictEqual(firing?.subject, FIX)
          assert.strictEqual(firing?.event.name, "gitlab.merge_request.pipelineFailed")
          // Nothing runs before my go-ahead; I am told it waits.
          assert.isNull(firing?.run)
          const notices = yield* until(core.WatchNotifications(), (all) =>
            all.some((one) => one.source === CORE_SOURCE && one.kind === "automation.waiting"),
          )
          const notice = notices.find((one) => one.kind === "automation.waiting")
          assert.strictEqual(notice?.href, "/automations")
          assert.deepStrictEqual(
            notice !== undefined && isTextKey(notice.title) ? notice.title.params : null,
            { rule: "Fix failed pipelines", count: 1 },
          )
          const runs = yield* core
            .WatchRuns({ subject: subjectKey(FIX), limit: 10 })
            .pipe(Stream.runHead, Effect.map(Option.getOrThrow), Effect.timeout("10 seconds"))
          assert.deepStrictEqual(runs, [])

          // Released: it runs, launched by the rule with my go-ahead, and still asks to post.
          const { run } = yield* core.RunQueuedFiring({ id: firing?.id ?? "" })
          const launched = yield* until(core.WatchRun({ id: run }), () => true)
          assert.deepStrictEqual(launched.subject, FIX)
          assert.strictEqual(launched.launchedBy._tag, "Rule")
          assert.isTrue(launched.attended)
          const { asked, done } = yield* answerThePost(run, new Deny({ reason: "Not now." }))
          assert.strictEqual(asked.preview?.text, FIX_THE_PIPELINE_COMMENT)
          assert.strictEqual(done.status, "succeeded")
          assert.deepStrictEqual(yield* sandbox.ListFakeWrites({ plugin: "gitlab" }), [])
          const after = yield* until(core.WatchAutomations(), (view) =>
            view.firings.some((one) => isOurs(one) && one.status === "launched"),
          )
          const released = after.firings.find(isOurs)
          assert.strictEqual(released?.run, run)
          assert.isTrue(released?.released)
        }),
      ),
    60_000,
  )
})
