import {
  type ActionDef,
  CORE_EVENT_KINDS,
  CORE_EVENTS_OWNER,
  type DaiveEvent,
  type EventKind,
  literal,
  RUN_TRANSITIONS,
  type Rule,
  type Run,
  type RunStatus,
  WORKSPACE_KIND,
} from "@daive/sdk/contracts"
import { type ActionKind, RunFailed } from "@daive/sdk/server"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it, vi } from "@effect/vitest"
import { Cause, Effect, Exit, FileSystem, Stream } from "effect"
import { Catalog } from "../../../src/server/catalog/index.ts"
import { dataIssue, declarationProblem } from "../../../src/server/events/domain/events.ts"
import { EventKinds, Events } from "../../../src/server/events/index.ts"
import { Launcher, runEventsOf } from "../../../src/server/runs/index.ts"
import { coreClient, TestApp } from "../../../src/testing/index.ts"
import { eventually, first } from "../../helpers.ts"
import { keptAlone } from "../../ruleKit.ts"
import { storedRun } from "../runs/runsKit.ts"
import { WorkspacePortsAt } from "../workspaces/ports.ts"
import { makeRepo } from "../workspaces/repos.ts"

// The app on a real repository: slower than the default under load.
vi.setConfig({ testTimeout: 60_000 })

const STATUSES = Object.keys(RUN_TRANSITIONS) as ReadonlyArray<RunStatus>

const runOf = (status: RunStatus, patch: Partial<Run> = {}): Run =>
  storedRun(0, "run-1", status, 0, patch)

/** What a run may be in a status: as it is, waiting for me, paused, abandoning, a step. */
const shapesOf = (status: RunStatus): ReadonlyArray<Run> => [
  runOf(status),
  runOf(status, { waitingForMe: true }),
  runOf(status, { paused: true }),
  runOf(status, { abandoning: true }),
  runOf(status, { parent: "run-0", launchedBy: { _tag: "Run", run: "run-0", step: "a#1" } }),
  runOf(status, { error: literal("Why"), limit: "cost", outputs: { summary: "Done" } }),
]

/** Every move a run can make, the status machine's, from being put on. */
const moves = (): ReadonlyArray<readonly [Run | undefined, Run]> =>
  STATUSES.flatMap((to) => [
    ...shapesOf(to).map((after) => [undefined, after] as const),
    ...STATUSES.filter((from) => from === to || RUN_TRANSITIONS[from].includes(to)).flatMap(
      (from) =>
        shapesOf(from).flatMap((before) =>
          shapesOf(to).map((after) => [before, { ...after, parent: before.parent }] as const),
        ),
    ),
  ])

const kindOf = (name: string): EventKind | undefined =>
  CORE_EVENT_KINDS.find((kind) => kind.name === name)

describe("the core's kinds of events", () => {
  it("are a sound declaration of the core, run, session, workspace, space and clock kinds only", () => {
    assert.isNull(declarationProblem(CORE_EVENTS_OWNER, CORE_EVENT_KINDS))
    for (const kind of CORE_EVENT_KINDS) {
      assert.strictEqual(kind.owner, CORE_EVENTS_OWNER, kind.name)
      assert.match(kind.name, /^core\.(run|session|workspace|space|clock)\.[a-zA-Z]+$/)
      assert.isAbove(kind.description.length, 0, kind.name)
    }
  })

  it("carry no field that could hold a text: what was said is read where it is kept", () => {
    for (const kind of CORE_EVENT_KINDS) {
      for (const [field, type] of Object.entries(kind.data.record)) {
        assert.isFalse(type === "text" || type === "markdown", `${kind.name}.${field}`)
      }
    }
  })

  it("name every event a run records, and each run kind is recorded by some move", () => {
    const recorded = new Set<string>()
    for (const [before, after] of moves()) {
      for (const event of runEventsOf(before, after)) {
        recorded.add(event.name)
        const kind = kindOf(event.name)
        assert.isDefined(kind, event.name)
        if (kind !== undefined) assert.isNull(dataIssue(kind, event.data), event.name)
      }
    }
    const runKinds = CORE_EVENT_KINDS.map((kind) => kind.name).filter((name) =>
      name.startsWith("core.run."),
    )
    assert.deepStrictEqual([...recorded].sort(), [...runKinds].sort())
  })
})

/** The real app with the repository `api` of the person's home folder added as a workspace. */
const withApp = <A, E, R>(test: (workspace: string) => Effect.Effect<A, E, R>) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const root = yield* fs.realPath(yield* fs.makeTempDirectoryScoped({ prefix: "daive-events-" }))
    const home = `${root}/home`
    yield* fs.makeDirectory(`${home}/user-home`, { recursive: true })
    yield* makeRepo(`${home}/user-home`, "api").pipe(Effect.provide(WorkspacePortsAt(root)))
    return yield* Effect.gen(function* () {
      const { id } = yield* (yield* coreClient).AddWorkspace({ path: "~/api" })
      return yield* test(id)
    }).pipe(Effect.provide(TestApp({ home })))
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer))

const definitionOf = (name: string): ActionDef => ({
  name,
  label: literal(name),
  description: literal(name),
  inputs: [],
  outputs: [],
  bindings: [{ kind: WORKSPACE_KIND }],
  effects: "read",
  issues: [],
})

/**
 * The kind `acme`: `lead` launches the step `help`, which opens a session and ends; `broken`
 * fails.
 */
const acmeKind: ActionKind = {
  kind: "acme",
  label: literal("Acme"),
  definitions: Stream.concat(
    Stream.make(["lead", "help", "broken"].map(definitionOf)),
    Stream.never,
  ),
  start: (scope) => {
    switch (scope.run.subject.name) {
      case "lead":
        return Effect.gen(function* () {
          const step = yield* Effect.orDie(
            scope.children.launch({
              subject: { kind: "acme", name: "help" },
              targets: [],
              inputs: {},
              place: "parent",
              step: "help#1",
            }),
          )
          yield* Stream.runDrain(scope.children.follow(step.id))
        })
      case "help":
        return Effect.asVoid(Effect.orDie(scope.openSession({})))
      default:
        return Effect.fail(new RunFailed({ message: literal("It broke.") }))
    }
  },
}

const ruleOn = (name: string): Rule => ({
  id: "r-1",
  name: "When something happens",
  enabled: true,
  on: ["core.run.failed"],
  where: {},
  subject: { kind: "acme", name },
  inputs: {},
  owner: "core",
  since: 0,
  createdAt: 0,
  updatedAt: 0,
  allowed: { at: 0, saw: null },
})

/** The events of the tree of `root`, oldest first, once `name` was recorded about `about`. */
const treeEvents = (root: string, name: string, about: string) =>
  Effect.gen(function* () {
    const events = yield* Events
    const view = yield* eventually(events.view({ root }), (it) =>
      it.events.some((one) => one.name === name && one.scope?.run === about),
    )
    return view.events.toReversed()
  })

const find = (events: ReadonlyArray<DaiveEvent>, name: string, run: string) =>
  events.find((one) => one.name === name && one.scope?.run === run)

describe("the core's events in a running Daive", () => {
  it.live("are declared while it runs, by the core alone", () =>
    withApp(() =>
      Effect.gen(function* () {
        const client = yield* coreClient
        const listed = yield* first(client.WatchEventKinds(), (all: ReadonlyArray<EventKind>) =>
          all.some((one) => one.name === "core.run.succeeded"),
        )
        const names = new Set(listed.map((one) => one.name))
        for (const kind of CORE_EVENT_KINDS) assert.isTrue(names.has(kind.name), kind.name)

        // A second declaration under the core's name dies: nobody else declares them.
        const kinds = yield* EventKinds
        const again = yield* Effect.exit(
          Effect.scoped(kinds.declare(CORE_EVENTS_OWNER, CORE_EVENT_KINDS)),
        )
        assert.isTrue(Exit.isFailure(again) && Cause.hasDies(again.cause))
        assert.isNotNull(yield* kinds.find("core.session.started"))
      }),
    ),
  )

  it.live("of a rule's run tree are scoped to each run, its root and the chain it is part of", () =>
    withApp((workspace) =>
      Effect.gen(function* () {
        yield* (yield* Catalog).registerActionKind("acme", acmeKind)
        const launcher = yield* Launcher
        const target = { kind: WORKSPACE_KIND, id: workspace }
        // A rule fired, two deep, on an event someone else wrote.
        const top = yield* launcher.launchByRule(yield* keptAlone(ruleOn("lead")), {
          event: "ev-9",
          depth: 2,
          target,
          outside: true,
        })
        yield* treeEvents(top.id, "core.run.returned", top.id)
        const recorded = yield* treeEvents(top.id, "core.run.succeeded", top.id)
        const step = find(recorded, "core.run.childLaunched", top.id)?.data.run
        if (typeof step !== "string") return yield* Effect.die("no step")
        const chain = { root: top.id, cause: "ev-9", depth: 2 }

        // The top: queued, started, its step launched and returned, succeeded; scoped by itself.
        // (Its step's return and its own end are recorded by two runs at once: in either order.)
        const ofTop = recorded.filter((one) => one.scope?.run === top.id).map((one) => one.name)
        assert.deepStrictEqual(ofTop.slice(0, 3), [
          "core.run.queued",
          "core.run.started",
          "core.run.childLaunched",
        ])
        assert.deepStrictEqual(ofTop.slice(3).sort(), ["core.run.returned", "core.run.succeeded"])
        const queued = find(recorded, "core.run.queued", top.id)
        assert.deepStrictEqual(queued?.scope, { run: top.id, ...chain })
        assert.deepStrictEqual(queued?.source, {
          owner: CORE_EVENTS_OWNER,
          ref: top.id,
          href: `/runs/${top.id}`,
        })
        // Started from what someone else wrote: what it records is not mine.
        assert.strictEqual(queued?.trust, "outside")
        assert.deepStrictEqual(queued?.data, {
          run: top.id,
          action: "lead",
          actionKind: "acme",
          targets: [{ kind: WORKSPACE_KIND, id: workspace, label: "api" }],
          status: "queued",
        })

        // The step's own events are its, in the same tree and chain; its launch and its return
        // are its parent's, about it.
        assert.deepStrictEqual(find(recorded, "core.run.started", step)?.scope, {
          run: step,
          ...chain,
        })
        const launched = find(recorded, "core.run.childLaunched", top.id)
        assert.deepStrictEqual([launched?.data.parent, launched?.source.ref], [top.id, step])
        const returned = find(recorded, "core.run.returned", top.id)
        assert.deepStrictEqual([returned?.data.run, returned?.data.status], [step, "succeeded"])

        // Its session's events too, scoped to the step that opened it.
        const started = yield* treeEvents(top.id, "core.session.started", step)
        const session = find(started, "core.session.started", step)
        assert.deepStrictEqual(session?.scope, {
          run: step,
          ...chain,
          session: session?.data.session as string,
        })

        // Every one of them follows its kind.
        for (const one of yield* treeEvents(top.id, "core.run.succeeded", top.id)) {
          const kind = kindOf(one.name)
          assert.isDefined(kind, one.name)
          if (kind !== undefined) assert.isNull(dataIssue(kind, one.data), one.name)
        }
      }),
    ),
  )

  it.live("of a run no rule launched name its tree only, and say why it failed", () =>
    withApp((workspace) =>
      Effect.gen(function* () {
        yield* (yield* Catalog).registerActionKind("acme", acmeKind)
        const launcher = yield* Launcher
        const run = yield* launcher.launchByTrigger("acme", {
          trigger: "t-1",
          subject: { kind: "acme", name: "broken" },
          targets: [{ kind: WORKSPACE_KIND, id: workspace }],
        })
        const recorded = yield* treeEvents(run.id, "core.run.failed", run.id)
        const failed = find(recorded, "core.run.failed", run.id)
        assert.deepStrictEqual(failed?.scope, { run: run.id, root: run.id })
        assert.deepStrictEqual([failed?.data.status, failed?.data.reason], ["failed", "It broke."])
        assert.strictEqual(failed?.trust, "own")
        // Another tree is not in this one.
        const other = yield* launcher.launchByTrigger("acme", {
          trigger: "t-1",
          subject: { kind: "acme", name: "broken" },
          targets: [{ kind: WORKSPACE_KIND, id: workspace }],
        })
        yield* treeEvents(other.id, "core.run.failed", other.id)
        const mine = yield* treeEvents(run.id, "core.run.failed", run.id)
        assert.isTrue(mine.every((one) => one.scope?.root === run.id))
      }),
    ),
  )
})
