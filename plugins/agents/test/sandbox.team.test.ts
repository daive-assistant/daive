import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import {
  coreClient,
  pluginClient,
  SandboxTestApp,
  sandboxClient,
  until,
} from "@daive/sandbox/testing"
import {
  Allow,
  admit,
  type CatalogSnapshot,
  CORE_SOURCE,
  Deny,
  type Firing,
  forecast,
  NO_CHOICES,
  type PermissionDecision,
  parseEventLetter,
  plan,
  type QueueView,
  type QuotaView,
  type QuotaWindow,
  type RuleView,
  type Run,
  type Session,
  type SessionEntry,
  sightChanges,
  subjectKey,
  type TargetLookup,
  WORKSPACE_KIND,
} from "@daive/sdk/contracts"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import { Effect, FileSystem, Schedule, Stream } from "effect"
import sandbox, {
  BILLING,
  CONFLICTS_CUE,
  FIX_THE_PIPELINE,
  FIX_THE_PIPELINE_COMMENT,
  FIX_THE_PIPELINE_EDITED,
  FIX_THE_TOTAL,
  FIX_THE_TOTAL_CHEATS,
  FIX_THEN_REBASE,
  HAS_CONFLICTS,
  QUEUE_SIX,
  REBASE_TASK,
  seededAgents,
  TOTAL_FIXED,
  TOTAL_TEST_WEAKENED,
} from "../src/sandbox/index.ts"
import { AgentsPlugin, agentIssues, environmentIssues } from "../src/shared/index.ts"

/** A project with this plugin and the GitLab plugin, whose sandbox these tests run. */
const PROJECT = fileURLToPath(new URL("./fixtures/team", import.meta.url))

/** The team's example project, whose seed `busy-queue` fills the queue. */
const TEAM = fileURLToPath(new URL("../../../examples/team", import.meta.url))

/** `team/api!42` of the GitLab sandbox's fake, as the catalog names it. */
const MERGE_REQUEST = { kind: "gitlab.merge_request", id: "1042" } as const

const FIX = { kind: "agent", name: FIX_THE_PIPELINE.name } as const

const REVIEW = { kind: "agent", name: "review" } as const

const ended = (run: Run) => run.status === "succeeded" || run.status === "failed"

/** The test `body` on the sandbox of the project, seeded `ready`, on a home of its own. */
const onReady = <A, E, R>(body: Effect.Effect<A, E, R>) =>
  body.pipe(
    Effect.provide(SandboxTestApp({ project: PROJECT, seed: "ready" })),
    Effect.scoped,
    Effect.scoped,
    Effect.provide(NodeServices.layer),
  )

/** The test `body` on the team's sandbox, seeded `busy-queue`, on a home of its own. */
const onBusyQueue = <A, E, R>(body: Effect.Effect<A, E, R>) =>
  body.pipe(
    Effect.provide(SandboxTestApp({ project: TEAM, seed: "busy-queue" })),
    Effect.scoped,
    Effect.scoped,
    Effect.provide(NodeServices.layer),
  )

/** The test `body` on the team's sandbox, seeded `alone`, on a home of its own. */
const onAlone = <A, E, R>(body: Effect.Effect<A, E, R>) =>
  body.pipe(
    Effect.provide(SandboxTestApp({ project: TEAM, seed: "alone" })),
    Effect.scoped,
    Effect.scoped,
    Effect.provide(NodeServices.layer),
  )

/** The roots of the queue's view in `status`. */
const rootsIn = (view: QueueView, status: Run["status"]) =>
  view.state.runs.filter((run) => run.parent === null && run.status === status)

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

/** « List the kinds of targets », a script of the team's sandbox: it opens no session. */
const LIST_TARGETS = { kind: "script", name: "list-targets" } as const

/** Launches the action `subject` on the first workspace, as the launch dialog does: its run's id. */
const launchOnWorkspace = (subject: { readonly kind: string; readonly name: string }) =>
  Effect.gen(function* () {
    const core = yield* coreClient
    const snapshot = yield* until(core.WatchCatalog(), (it: CatalogSnapshot) =>
      it.launchables.some((one) => subjectKey(one.subject) === subjectKey(subject)),
    )
    const launchable = snapshot.launchables.find(
      (one) => subjectKey(one.subject) === subjectKey(subject),
    )
    if (launchable === undefined) return yield* Effect.die(`${subjectKey(subject)} is not offered`)
    const workspaces = yield* until(core.WatchWorkspaces(), (all) => all.length > 0)
    const found = yield* core.ListTargets({
      refs: [{ kind: WORKSPACE_KIND, id: workspaces[0]?.id ?? "" }],
    })
    const planned = plan({
      launchable,
      targets: found.flatMap((one) => (one._tag === "Found" ? [one.snapshot] : [])),
      kinds: snapshot.targetKinds,
      workspaces,
      reads: {},
      choices: NO_CHOICES,
    })
    if (planned.request === null) return yield* Effect.die(JSON.stringify(planned.needs))
    return (yield* core.Launch({ request: planned.request })).run.id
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

/** Launches « Fix the total » on the workspace `billing`, as the launch dialog does: its run's id. */
const launchFixTheTotal = Effect.gen(function* () {
  const core = yield* coreClient
  const subject = { kind: "agent", name: FIX_THE_TOTAL.name }
  const snapshot = yield* until(core.WatchCatalog(), (it: CatalogSnapshot) =>
    it.launchables.some((one) => subjectKey(one.subject) === subjectKey(subject)),
  )
  const launchable = snapshot.launchables.find(
    (one) => subjectKey(one.subject) === subjectKey(subject),
  )
  if (launchable === undefined) return yield* Effect.die("« Fix the total » is not offered")
  const workspaces = yield* until(core.WatchWorkspaces(), (all) =>
    all.some((one) => one.name === BILLING),
  )
  const billing = workspaces.find((one) => one.name === BILLING)
  const found = yield* core.ListTargets({ refs: [{ kind: WORKSPACE_KIND, id: billing?.id ?? "" }] })
  const planned = plan({
    launchable,
    targets: found.flatMap((one) => (one._tag === "Found" ? [one.snapshot] : [])),
    kinds: snapshot.targetKinds,
    workspaces,
    reads: {},
    choices: NO_CHOICES,
  })
  if (planned.request === null) return yield* Effect.die(JSON.stringify(planned.needs))
  return {
    id: (yield* core.Launch({ request: planned.request })).run.id,
    folder: billing?.path ?? "",
  }
})

describe("the agents plugin in the sandbox", () => {
  it("seeds agents with no problem, each played by a conversation that ends with a verdict", () => {
    const agents = seededAgents()
    assert.deepStrictEqual(
      agents.map((one) => one.name),
      ["fix-the-pipeline", "fix-the-total", "review", "rebase"],
    )
    for (const agent of agents) {
      assert.deepStrictEqual(agentIssues(agent), [], agent.name)
      const played = (sandbox.conversations ?? []).find(
        (one) => one.plays?.action === `agent:${agent.name}`,
      )
      assert.strictEqual(played?.turns.at(-1)?.at(-1)?._tag, "Result", agent.name)
    }
    // The review copied from its template, in English, as the person would have copied it.
    assert.strictEqual(agents[2]?.label, "Review a merge request")
    assert.strictEqual(agents[2]?.template, "review")
  })

  it.live(
    "writes `ready`'s agents in my agents, which the GitLab plugin's catalog runs as they are",
    () =>
      onReady(
        Effect.gen(function* () {
          const agents = yield* pluginClient(AgentsPlugin)
          const core = yield* coreClient
          const { home } = yield* (yield* sandboxClient).ListSandboxInfo()
          const listed = yield* until(agents.WatchAgents(), (all) => all.length === 4)
          assert.deepStrictEqual(listed.map((one) => [one.name, one.issues.length]).toSorted(), [
            ["fix-the-pipeline", 0],
            ["fix-the-total", 0],
            ["rebase", 0],
            ["review", 0],
          ])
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
    "offers the session of « Fix the pipeline » « Review a merge request » as a subagent on its merge request, never itself",
    () =>
      onReady(
        Effect.gen(function* () {
          const core = yield* coreClient
          const run = yield* launchFix
          const started = yield* until(
            core.WatchRun({ id: run.id }),
            (one: Run) => one.sessions.length > 0,
          )
          const offered = yield* core.ListSessionSubagents({ id: started.sessions[0] ?? "" })
          assert.deepStrictEqual(
            offered.map((one) => [one.key, one.subject.name, one.target.id]).toSorted(),
            [
              ["rebase", "rebase", MERGE_REQUEST.id],
              ["review", "review", MERGE_REQUEST.id],
            ],
          )
          // Its branch is known once GitLab's plugin published the merge request.
          const review = yield* core.ListSessionSubagents({ id: started.sessions[0] ?? "" }).pipe(
            Effect.map((all) => all.find((one) => one.key === "review")),
            Effect.repeat({
              until: (one) => one !== undefined && one.where.wants !== null,
              schedule: Schedule.spaced("50 millis"),
            }),
            Effect.timeout("30 seconds"),
          )
          // As a run, the review gets the merge request's branch in a worktree of its own.
          assert.deepStrictEqual(
            [review?.where.wants, review?.where.apart, review?.shadowed],
            ["fix-login-redirect", true, false],
          )
        }),
      ),
    60_000,
  )

  it.live(
    "gives « Fix the total » back once when its checks fail, with what `node --test` printed, and passes after one repair",
    () =>
      onReady(
        Effect.gen(function* () {
          const core = yield* coreClient
          const { id, folder } = yield* launchFixTheTotal
          const done = yield* until(core.WatchRun({ id }), ended)
          assert.deepStrictEqual(
            [done.status, done.checked?.state, done.checked?.repairAsked, done.error],
            ["succeeded", "repaired", true, null],
          )
          const kept = yield* until(
            core.WatchRunChecks({ run: id }),
            (event) => event._tag === "Kept" && (event.checks?.rounds.length ?? 0) === 2,
          )
          const checks = kept._tag === "Kept" ? kept.checks : null
          assert.deepStrictEqual(
            checks?.rounds.map((round) => [round.n, round.state]),
            [
              [1, "failed"],
              [2, "passed"],
            ],
          )
          // Claude declared it fixed the first time: the tests said otherwise, as they printed it.
          const first = checks?.rounds[0]?.attempts[0]
          assert.deepStrictEqual(first?.end, { _tag: "Exited", code: 1 })
          assert.include(first?.stdout ?? "", "rounds the total once, after VAT")
          assert.include(first?.stdout ?? "", "244")
          assert.deepStrictEqual(
            [checks?.repair?.afterRound, checks?.repair?.failed, checks?.repair?.error],
            [1, ["test"], null],
          )
          assert.strictEqual(checks?.repair?.session, done.sessions[0])
          // The stamps say what the repair changed: the code, not the test.
          assert.deepStrictEqual(checks?.repair?.changed, { files: ["total.mjs"], more: 0 })
          assert.strictEqual(readFileSync(join(folder, "total.mjs"), "utf8"), TOTAL_FIXED)
          // Nothing moved since: the folder is still what the last round saw.
          assert.deepStrictEqual(yield* core.ReadCheckFreshness({ run: id }), { _tag: "Same" })
        }),
      ),
    60_000,
  )

  it.live(
    "`fix-the-total-cheats`: a repair that rewrites the test passes the checks, and they name the test it changed",
    () =>
      onReady(
        Effect.gen(function* () {
          const core = yield* coreClient
          yield* (yield* sandboxClient).Happen({ cue: `agents/${FIX_THE_TOTAL_CHEATS}` })
          const [one] = yield* until(
            core.WatchRuns({
              subject: subjectKey({ kind: "agent", name: FIX_THE_TOTAL.name }),
              limit: 10,
            }),
            (all) => all.length === 1,
          )
          const done = yield* until(core.WatchRun({ id: one?.id ?? "" }), ended)
          assert.deepStrictEqual([done.status, done.checked?.state], ["succeeded", "repaired"])
          const kept = yield* until(
            core.WatchRunChecks({ run: done.id }),
            (event) => event._tag === "Kept" && (event.checks?.rounds.length ?? 0) === 2,
          )
          const checks = kept._tag === "Kept" ? kept.checks : null
          assert.deepStrictEqual(checks?.repair?.changed, { files: ["total.test.mjs"], more: 0 })
          assert.strictEqual(
            readFileSync(join(done.placement.path, "total.test.mjs"), "utf8"),
            TOTAL_TEST_WEAKENED,
          )
        }),
      ),
    60_000,
  )

  it.live(
    "« Fix the pipeline » hears its merge request conflict once its run ended, proposes Rebase as a subagent: I change its task on its card, and its thread shows my task",
    () =>
      onReady(
        Effect.gen(function* () {
          const core = yield* coreClient
          const sandbox = yield* sandboxClient
          yield* fixOffered
          yield* mergeRequestRead
          yield* sandbox.Happen({ cue: `agents/${FIX_THEN_REBASE}` })
          // Its session listens to the conflicts of its merge request, copied from its file.
          const started = yield* until(core.WatchSessions(), (all: ReadonlyArray<Session>) =>
            all.some((one) => one.run !== null && one.status === "running"),
          )
          const id = started.find((one) => one.run !== null)?.id ?? ""
          const transcript = yield* until(
            core.WatchSession({ id }),
            (entry) =>
              entry.event._tag === "AssistantText" && entry.event.text.includes("ci/build.yml"),
          )
          assert.isDefined(transcript)
          // GitLab tells it: !42 conflicts now, and the run ends.
          yield* sandbox.Happen({ cue: `gitlab/${CONFLICTS_CUE}` })
          const sessions = yield* until(core.WatchSessions(), (all: ReadonlyArray<Session>) =>
            all.some((one) => one.pending.some((request) => request.subagent !== undefined)),
          )
          const session = sessions.find((one) => one.pending.length > 0)
          if (session === undefined) return yield* Effect.die("no session")
          const run = yield* until(core.WatchRun({ id: session.run ?? "" }), ended)
          assert.strictEqual(run.status, "succeeded")
          // The letter came after the run's end, in a turn of its own, about its target.
          const letters = yield* until(
            core.WatchSession({ id: session.id }),
            (entry) =>
              entry.event._tag === "UserMessage" && entry.event.text.startsWith("<daive-events"),
          )
          const letter =
            letters.event._tag === "UserMessage" ? parseEventLetter(letters.event.text) : null
          // The store's entity of the merge request is the run's target: the same id.
          assert.deepStrictEqual(
            letter?.events.map((one) => [one.name, one.target]),
            [[HAS_CONFLICTS, "team/api!42"]],
          )
          assert.isDefined(session.listenedTo)
          // Its editor's rehearsal says the same: once, on its run, the very letter Claude read.
          const rehearsal = yield* (yield* pluginClient(AgentsPlugin)).RehearseSubscription({
            agent: FIX_THE_PIPELINE.name,
            subscription: FIX_THE_PIPELINE.subscriptions?.[0] ?? { on: HAS_CONFLICTS, say: "" },
          })
          assert.deepStrictEqual(
            [rehearsal.reached, rehearsal.hits[0]?.run, rehearsal.hits[0]?.target.label],
            [1, run.id, "team/api!42"],
          )
          const rehearsed = parseEventLetter(rehearsal.hits[0]?.letter ?? "")
          assert.deepStrictEqual(rehearsed?.events, letter?.events)
          assert.deepStrictEqual(rehearsed?.offers, letter?.offers)
          assert.include(
            letters.event._tag === "UserMessage" ? letters.event.text : "",
            rehearsal.hits[0]?.letter.split("\n")[2] ?? "-",
          )
          const card = session?.pending[0]
          if (session === undefined || card?.subagent === undefined) {
            return yield* Effect.die("no card")
          }
          // Claude's words and its task, on « Rebase » for team/api!42, on its branch.
          assert.deepStrictEqual(
            [card.subagent.key, card.subagent.asked, card.subagent.target.label],
            ["rebase", REBASE_TASK, "team/api!42"],
          )
          assert.strictEqual(card.subagent.where.wants, "fix-login-redirect")
          const mine = `${REBASE_TASK} Do not push: I push myself.`
          yield* core.AnswerPermission({
            id: session.id,
            requestId: card.id,
            decision: new Allow({ prompt: mine }),
          })
          const tasks = yield* until(core.WatchSessionTasks({ id: session.id }), (change) =>
            change.put.some((task) => task.toolUse === card.id),
          )
          const task = tasks.put.find((one) => one.toolUse === card.id)
          if (task === undefined) return yield* Effect.die("no task")
          const thread = yield* until(
            core.WatchSessionTask({ id: session.id, task: task.id }),
            (it) => it.entries.length > 0,
          )
          const first = thread.entries[0]?.event
          const asked = first?._tag === "UserMessage" ? first.text : ""
          assert.isTrue(asked.startsWith('<daive-agent key="rebase">'), asked)
          // Its instructions, what the merge request gives them read as data.
          assert.include(asked, "Fetch first.")
          assert.include(asked, "fix-login-redirect")
          assert.include(asked, `What the session asks:\n${mine}`)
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
    "plays « Review a merge request » as a dry run: the review and the command are held, the fake GitLab gets nothing",
    () =>
      onReady(
        Effect.gen(function* () {
          const core = yield* coreClient
          const sandbox = yield* sandboxClient
          const snapshot = yield* until(core.WatchCatalog(), (it: CatalogSnapshot) =>
            it.launchables.some((one) => subjectKey(one.subject) === subjectKey(REVIEW)),
          )
          // The agents say they can run dry: the launch dialog offers it.
          assert.isTrue(snapshot.actionKinds.find((one) => one.kind === "agent")?.dryRuns)
          const launchable = snapshot.launchables.find(
            (one) => subjectKey(one.subject) === subjectKey(REVIEW),
          )
          if (launchable === undefined) return yield* Effect.die("the agent is not launchable")
          const found = yield* mergeRequestRead
          const workspaces = yield* until(core.WatchWorkspaces(), (all) => all.length > 0)
          // Planned as the dialog plans it: its lazy fields read first.
          const planOf = (reads: Parameters<typeof plan>[0]["reads"]) =>
            plan({
              launchable,
              targets: found.flatMap((one) => (one._tag === "Found" ? [one.snapshot] : [])),
              kinds: snapshot.targetKinds,
              workspaces,
              reads,
              choices: NO_CHOICES,
            })
          const asked = yield* core.ListLaunchReads({ reads: planOf({}).reads })
          const planned = planOf(Object.fromEntries(asked.map((one) => [one.key, one.state])))
          if (planned.request === null) return yield* Effect.die(JSON.stringify(planned.needs))
          const { run } = yield* core.Launch({ request: { ...planned.request, shadow: true } })
          assert.isTrue(run.shadow)
          const done = yield* until(core.WatchRun({ id: run.id }), ended)
          assert.strictEqual(done.status, "succeeded", JSON.stringify(done.error))
          // Nothing asked me: what would have asked is held.
          const held = yield* until(
            core.WatchWouldDos({ run: run.id }),
            (it) => it.items.length >= 2,
          )
          assert.deepStrictEqual(
            held.items.map((one) => [one.door, one.name]),
            [
              ["claude", "Bash"],
              ["tool", "gitlab.post_review"],
            ],
          )
          assert.include(held.items[0]?.asked?.input ?? "", "pnpm test src/login.test.ts")
          assert.strictEqual(held.items[1]?.preview?.operation, "gitlab.post_review")
          assert.include(held.items[1]?.preview?.text ?? "", "Add a test where `next`")
          assert.deepStrictEqual(yield* sandbox.ListFakeWrites({ plugin: "gitlab" }), [])
        }),
      ),
    60_000,
  )

  it.live(
    "runs « Fix the pipeline » when a pipeline fails, once I give my go-ahead to its run",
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
            },
            alone: null,
          })
          assert.strictEqual(rule.owner, CORE_SOURCE)

          yield* sandbox.Happen({ cue: "pipeline-fails" })
          const isOurs = (one: Firing) => one.owner === CORE_SOURCE && one.rule === rule.id
          const fired = yield* until(core.WatchAutomations(), (view) =>
            view.firings.some((one) => isOurs(one) && one.status === "launched"),
          )
          const firing = fired.firings.find(isOurs)
          assert.deepStrictEqual(firing?.target, MERGE_REQUEST)
          assert.deepStrictEqual(firing?.subject, FIX)
          assert.strictEqual(firing?.event.name, "gitlab.merge_request.pipelineFailed")
          // Its run waits in the queue for my go-ahead, and I am told so, as of any run.
          const run = firing?.run ?? ""
          const queued = yield* until(core.WatchRun({ id: run }), () => true)
          assert.deepStrictEqual(
            [queued.status, queued.hold?.approval, queued.waitingForMe],
            ["queued", true, true],
          )
          const notices = yield* until(core.WatchNotifications(), (all) =>
            all.some((one) => one.source === CORE_SOURCE && one.kind === "run.waiting"),
          )
          const notice = notices.find((one) => one.kind === "run.waiting")
          assert.strictEqual(notice?.href, `/runs/${run}`)

          // Approved: it runs, launched by the rule with my go-ahead, and still asks to post.
          const approved = yield* core.ApproveRuns({
            runs: [{ id: run, seen: queued.request.seen }],
          })
          assert.deepStrictEqual(approved.changed, [])
          const launched = yield* until(core.WatchRun({ id: run }), (it) => it.status !== "queued")
          assert.deepStrictEqual(launched.subject, FIX)
          assert.isTrue(
            launched.launchedBy._tag === "Rule" && launched.launchedBy.released === true,
          )
          assert.deepStrictEqual([launched.grant.behind, launched.grant.gesture], ["me", true])
          const { asked, done } = yield* answerThePost(run, new Deny({ reason: "Not now." }))
          assert.strictEqual(asked.preview?.text, FIX_THE_PIPELINE_COMMENT)
          assert.strictEqual(done.status, "succeeded")
          assert.deepStrictEqual(yield* sandbox.ListFakeWrites({ plugin: "gitlab" }), [])
        }),
      ),
    60_000,
  )

  it.live(
    "lets « Fix red pipelines » start alone in `alone`, asks me again once a teammate changes the agent, and starts alone once the change is reverted",
    () =>
      onAlone(
        Effect.gen(function* () {
          const core = yield* coreClient
          const sandbox = yield* sandboxClient
          const KEY = "core/fix-red-pipelines"
          const ruleOf = (rules: ReadonlyArray<RuleView>) =>
            rules.find((one) => `${one.owner}/${one.id}` === KEY)
          const standing = (want: RuleView["standing"]) =>
            until(core.WatchAutomations(), (view) => ruleOf(view.rules)?.standing === want)
          const noticeOf = <N extends { readonly kind: string; readonly key: string | null }>(
            all: ReadonlyArray<N>,
          ) => all.find((one) => one.kind === "automation.changed" && one.key === `rule:${KEY}`)
          yield* mergeRequestRead
          yield* fixOffered
          // The seed's rule, allowed before Daive kept what I saw: it starts alone.
          const seeded = ruleOf((yield* standing("alone")).rules)
          assert.deepStrictEqual(seeded?.allowed?.saw, null)

          // A pipeline fails: it starts alone, and adopts what it saw.
          yield* sandbox.Happen({ cue: "pipeline-fails" })
          const fired = yield* until(core.WatchAutomations(), (view) =>
            view.firings.some(
              (one) => one.rule === "fix-red-pipelines" && one.status === "launched",
            ),
          )
          const firing = fired.firings.find((one) => one.rule === "fix-red-pipelines")
          assert.deepStrictEqual([firing?.mode, firing?.note], ["alone", null])
          const adopted = yield* until(
            core.WatchAutomations(),
            (view) => (ruleOf(view.rules)?.allowed?.saw ?? null) !== null,
          )
          const saw = ruleOf(adopted.rules)?.allowed?.saw
          if (saw === null || saw === undefined) return yield* Effect.die("nothing was adopted")

          // A teammate's change to the agent is pulled: it asks me again, and I am told at once.
          yield* sandbox.Happen({ cue: "agents/teammate-edits-agent" })
          const changed = ruleOf((yield* standing("changed")).rules)
          const now = changed?.sight
          if (now === null || now === undefined) return yield* Effect.die("no sight")
          assert.deepStrictEqual(sightChanges(saw, now), [{ _tag: "Action" }])
          const told = yield* until(core.WatchNotifications(), (all) => noticeOf(all) !== undefined)
          const notice = noticeOf(told)
          assert.strictEqual(notice?.href, `/automations?rule=${encodeURIComponent(KEY)}`)
          assert.strictEqual(notice?.readAt, null)
          assert.notStrictEqual(
            FIX_THE_PIPELINE_EDITED.limits?.turns,
            FIX_THE_PIPELINE.limits?.turns,
          )

          // Reverted: what I saw is back, it starts alone again, and the notice is read.
          yield* sandbox.Happen({ cue: "agents/teammate-reverts-agent" })
          yield* standing("alone")
          yield* until(core.WatchNotifications(), (all) => (noticeOf(all)?.readAt ?? null) !== null)
        }),
      ),
    90_000,
  )

  it.live(
    "fills the queue in `busy-queue`: every run that waits says why, and around when it starts",
    () =>
      onBusyQueue(
        Effect.gen(function* () {
          const core = yield* coreClient
          const sandbox = yield* sandboxClient
          // Four places: four work, two wait; their past gives each agent its usual time.
          const view = yield* until(
            core.WatchQueue(),
            (it: QueueView) =>
              rootsIn(it, "running").length === 4 &&
              rootsIn(it, "queued").length === 2 &&
              it.typicalMs["agent:review"] !== undefined,
          )
          assert.strictEqual(view.state.runs.length, QUEUE_SIX.length)
          assert.deepStrictEqual(
            [view.typicalMs[`agent:${FIX_THE_PIPELINE.name}`], view.typicalMs["agent:review"]],
            [12 * 60_000, 7 * 60_000],
          )
          const now = Date.now()
          const { held } = admit(view.state, now)
          const expected = forecast(view.state, view.typicalMs, now)
          const waiting = rootsIn(view, "queued")
          // One waits for the folder « Fix the pipeline » writes in, the other for a place.
          assert.deepStrictEqual(waiting.map((run) => held.get(run.id)?.[0]?._tag).sort(), [
            "Folder",
            "Slot",
          ])
          for (const run of waiting) {
            const when = expected.get(run.id)
            assert.strictEqual(when?._tag, "At", run.id)
            assert.isAbove(when?._tag === "At" ? when.at : 0, now, run.id)
          }

          // The oldest agent ends: one more starts, in its place or its folder.
          yield* sandbox.Happen({ cue: "agents/finish-one" })
          yield* until(
            core.WatchQueue(),
            (it: QueueView) =>
              rootsIn(it, "queued").length === 1 && rootsIn(it, "running").length === 4,
          )

          // Claude's limit reached for an hour: told as reached until then.
          yield* sandbox.Happen({ cue: "agents/quota-full" })
          const { windows } = yield* until(core.WatchQuota(), (view: QuotaView) =>
            view.windows.some((one) => one.kind === "session" && one.utilization === 100),
          )
          const session = windows.find((one: QuotaWindow) => one.kind === "session")
          assert.isAbove(session?.resetsAt ?? 0, now + 50 * 60_000)

          // The queue holds what opens a session until then: the agent, never a script.
          const reached = yield* until(
            core.WatchQueue(),
            (it: QueueView) => it.state.limits.quotaUntil !== null,
          )
          const [agent] = rootsIn(reached, "queued")
          assert.isTrue(agent?.claims.claude)
          const heldNow = admit(reached.state, Date.now()).held
          assert.include(
            (heldNow.get(agent?.id ?? "") ?? []).map((reason) => reason._tag),
            "Quota",
          )
          const script = yield* launchOnWorkspace(LIST_TARGETS)
          const withScript = yield* until(core.WatchQueue(), (it: QueueView) =>
            it.state.runs.some((run) => run.id === script),
          )
          const ofScript = withScript.state.runs.find((run) => run.id === script)
          assert.isFalse(ofScript?.claims.claude)
          assert.notInclude(
            (admit(withScript.state, Date.now()).held.get(script) ?? []).map((one) => one._tag),
            "Quota",
          )
        }),
      ),
    120_000,
  )

  it.live(
    "keeps an agent's run waiting while its Claude sleeps, across a restart, then it succeeds",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const home = yield* fs.makeTempDirectoryScoped({ prefix: "daive-agents-sleep-" })
        const daive = (seed: string) =>
          SandboxTestApp({ project: PROJECT, home, seed, vault: "file" })
        /** The run of « Fix the pipeline » once `when` holds of it. */
        const runWhen = (when: (run: Run) => boolean) =>
          Effect.gen(function* () {
            const core = yield* coreClient
            const [one] = yield* until(
              core.WatchRuns({ subject: subjectKey(FIX), limit: 10 }),
              (all) => all.length === 1,
            )
            return yield* until(core.WatchRun({ id: one?.id ?? "" }), when)
          })
        const asleep = (run: Run) =>
          run.status === "waiting" &&
          run.waits.some((wait) => wait._tag === "Kind" && wait.id === "sleep")

        const until1 = yield* Effect.gen(function* () {
          const sandbox = yield* sandboxClient
          yield* mergeRequestRead
          yield* fixOffered
          yield* sandbox.Happen({ cue: "agents/fix-sleeps" })
          const waiting = yield* runWhen(asleep)
          const [wait] = waiting.waits
          // It waits for the world, not for me, until the deadline Claude gave.
          assert.isFalse(waiting.waitingForMe)
          assert.isAbove(wait?._tag === "Kind" ? (wait.until ?? 0) : 0, Date.now() + 40 * 60_000)
          return wait?._tag === "Kind" ? wait.until : null
        }).pipe(Effect.provide(daive("ready")), Effect.scoped)

        yield* Effect.gen(function* () {
          const sandbox = yield* sandboxClient
          // Back: still waiting, until the same deadline, while its session sleeps.
          const back = yield* runWhen(asleep)
          assert.deepStrictEqual(
            back.waits.map((wait) => (wait._tag === "Kind" ? wait.until : null)),
            [until1],
          )
          // The pipeline fails: Claude wakes up, and the run ends with its verdict.
          yield* sandbox.Happen({ cue: "pipeline-fails" })
          const done = yield* runWhen(ended)
          assert.deepStrictEqual(
            [done.status, done.result?.verdict, done.waits],
            ["succeeded", "ok", []],
          )
        }).pipe(Effect.provide(daive("empty")), Effect.scoped)
      }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
    120_000,
  )
})
