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
  type CatalogSnapshot,
  isEnded,
  isTextKey,
  NO_CHOICES,
  type Notification,
  plan,
  type Run,
  type RunSummary,
  type Session,
  subjectKey,
  type TargetLookup,
} from "@daive/sdk/contracts"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it, vi } from "@effect/vitest"
import { Effect, Option, Stream } from "effect"
import { REVIEW_AND_TELL } from "../src/sandbox/index.ts"
import { ScriptsPlugin } from "../src/shared/plugin.ts"

// The real app and real processes of Node: slower than the default under load.
vi.setConfig({ testTimeout: 90_000 })

/** The team's project: the agents, GitLab and Scripts plugins, whose sandbox the test runs. */
const PROJECT = fileURLToPath(new URL("../../../examples/team", import.meta.url))

/** `team/api!42` of the GitLab sandbox's fake, as the catalog names it. */
const MERGE_REQUEST = { kind: "gitlab.merge_request", id: "1042" } as const

const SCRIPT = { kind: "script", name: REVIEW_AND_TELL.name } as const

/**
 * Once the module `daive:gitlab` is written: the scripts plugin writes it from the catalog, once
 * the GitLab plugin's operations are there.
 */
const gitlabModuleWritten = Effect.gen(function* () {
  const scripts = yield* pluginClient(ScriptsPlugin)
  const written = scripts
    .ListScriptTypes({ script: null })
    .pipe(Effect.map((types) => types.libraries.some((one) => one.specifier === "daive:gitlab")))
  const loop: Effect.Effect<void, unknown> = Effect.flatMap(written, (yes) =>
    yes ? Effect.void : Effect.andThen(Effect.sleep("100 millis"), loop),
  )
  yield* loop.pipe(Effect.timeout("30 seconds"))
})

/** Launches « Review and tell me » on `team/api!42`, as the launch dialog does: its run. */
const launchReviewAndTell = Effect.gen(function* () {
  const core = yield* coreClient
  const snapshot = yield* until(core.WatchCatalog(), (it: CatalogSnapshot) =>
    it.launchables.some(
      (one) => subjectKey(one.subject) === subjectKey(SCRIPT) && one.issues.length === 0,
    ),
  )
  const launchable = snapshot.launchables.find(
    (one) => subjectKey(one.subject) === subjectKey(SCRIPT),
  )
  if (launchable === undefined) return yield* Effect.die("the script is not launchable")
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
  return (yield* core.Launch({ request: planned.request })).run
})

describe("a script that calls an agent", () => {
  it.live(
    "runs the agent as a step of its run, whose review still asks me, then gives its output and tells me",
    () =>
      Effect.gen(function* () {
        yield* Effect.gen(function* () {
          const core = yield* coreClient
          const sandbox = yield* sandboxClient
          yield* gitlabModuleWritten

          // Launched by me on the merge request: the script's run starts.
          const launched = yield* launchReviewAndTell
          assert.deepStrictEqual(launched.subject, SCRIPT)
          assert.deepStrictEqual(launched.launchedBy, { _tag: "Me" })
          const parent = launched.id

          // The agent it launched is a run of its own, a step of the script's, on the same target.
          const [child] = yield* until(
            core.WatchRuns({ parent, limit: 10 }),
            (all: ReadonlyArray<RunSummary>) => all.length > 0,
          )
          if (child === undefined) return yield* Effect.die("no child run")
          assert.deepStrictEqual(child.subject, { kind: "agent", name: "review" })
          assert.deepStrictEqual(child.launchedBy, { _tag: "Run", run: parent, step: "script#1" })
          assert.strictEqual(child.parent, parent)
          // Its parent's grant, narrowed: mine, with no gesture of mine on it.
          const whole = yield* until(core.WatchRun({ id: child.id }), () => true)
          assert.deepStrictEqual([whole.grant.behind, whole.grant.gesture], ["me", false])
          assert.deepStrictEqual(
            Object.values(child.targets)
              .flat()
              .map((one) => [one.kind, one.id, one.label]),
            [[MERGE_REQUEST.kind, MERGE_REQUEST.id, "team/api!42"]],
          )

          // Its review asks me before it leaves, as when I launch the agent myself.
          const started = yield* until(
            core.WatchRun({ id: child.id }),
            (run: Run) => run.sessions.length > 0,
          )
          const session = started.sessions[0] ?? ""
          const sessions = yield* until(core.WatchSessions(), (all: ReadonlyArray<Session>) =>
            all.some((one) => one.id === session && one.pending.length > 0),
          )
          // The scripted review first asks to run the tests (a command, which I allow), then posts.
          const command = sessions.find((one) => one.id === session)?.pending[0]
          if (command === undefined) return yield* Effect.die("nothing was asked")
          assert.strictEqual(command.tool, "Bash")
          yield* core.AnswerPermission({
            id: session,
            requestId: command.id,
            decision: new Allow({ always: false }),
          })
          const posting = yield* until(core.WatchSessions(), (all: ReadonlyArray<Session>) =>
            all.some(
              (one) => one.id === session && one.pending.some((ask) => ask.tool !== command.tool),
            ),
          )
          const asked = posting.find((one) => one.id === session)?.pending[0]
          if (asked === undefined) return yield* Effect.die("nothing was asked")
          assert.strictEqual(asked.tool, "mcp__daive__gitlab_post_review")
          assert.strictEqual(asked.preview?.operation, "gitlab.post_review")
          assert.deepStrictEqual(asked.grants ?? [], [])
          // Nothing left before my answer, and the script waits for its agent.
          assert.deepStrictEqual(yield* sandbox.ListFakeWrites({ plugin: "gitlab" }), [])
          const waiting = yield* until(core.WatchRun({ id: parent }), () => true)
          assert.isFalse(isEnded(waiting.status))

          // Yes: the review leaves once, the agent's run ends, then the script's.
          yield* core.AnswerPermission({
            id: session,
            requestId: asked.id,
            decision: new Allow({ always: false }),
          })
          const agent = yield* until(core.WatchRun({ id: child.id }), (run: Run) =>
            isEnded(run.status),
          )
          assert.strictEqual(agent.status, "succeeded", JSON.stringify(agent.error))
          const writes = yield* sandbox.ListFakeWrites({ plugin: "gitlab" })
          assert.deepStrictEqual(
            writes.map((one) => [one.kind, one.entity]),
            [["merge_request.discussion", MERGE_REQUEST]],
          )
          const done = yield* until(core.WatchRun({ id: parent }), (run: Run) =>
            isEnded(run.status),
          )
          assert.strictEqual(done.status, "succeeded", JSON.stringify(done.error))
          assert.deepStrictEqual(done.outputs, { status: "succeeded" })
          // It read its merge request through `daive:gitlab`, from the fake GitLab.
          const log = yield* core.WatchRunLog({ id: parent, from: 0 }).pipe(
            Stream.runHead,
            Effect.timeoutOption("3 seconds"),
            Effect.map((chunk) => Option.getOrUndefined(Option.flatten(chunk))?.text ?? ""),
          )
          assert.include(log, "Reviewing team/api!42: ")

          // Its notice tells me how the review ended, and leads to the agent's run.
          const notices = yield* until(
            core.WatchNotifications(),
            (all: ReadonlyArray<Notification>) =>
              all.some((one) => one.source === "scripts" && one.kind === "message"),
          )
          const notice = notices.find((one) => one.source === "scripts" && one.kind === "message")
          assert.strictEqual(notice?.href, `/runs/${child.id}`)
          assert.deepStrictEqual(
            notice !== undefined && isTextKey(notice.title) ? notice.title.params : null,
            { script: REVIEW_AND_TELL.name, title: "Review of team/api!42 succeeded" },
          )
        }).pipe(Effect.provide(SandboxTestApp({ project: PROJECT, seed: "ready" })), Effect.scoped)
      }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )
})
