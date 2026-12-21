import { appendFileSync, readFileSync } from "node:fs"
import {
  type ActionDef,
  type CatalogSnapshot,
  keyedAfter,
  literal,
  NO_CHOICES,
  type OutputSpec,
  plan,
  type Run,
  type RunStepHead,
  type RunStepView,
  type Subject,
  subjectKey,
  type TargetLookup,
  WORKSPACE_KIND,
  type WorkNode,
} from "@daive/sdk/contracts"
import type { ActionKind } from "@daive/sdk/server"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it, vi } from "@effect/vitest"
import { Effect, FileSystem, Stream } from "effect"
import { Catalog } from "../../../src/server/catalog/index.ts"
import { coreClient, TestApp } from "../../../src/testing/index.ts"
import { eventually, first, keyOf } from "../../helpers.ts"
import { WorkspacePortsAt } from "../workspaces/ports.ts"
import { makeRepo } from "../workspaces/repos.ts"

// Two Daives one after the other, on a real repository.
vi.setConfig({ testTimeout: 60_000 })

/*
 * The core's step journal (spec 09, step 1), over WebSocket on the real app: a kind of the test,
 * `stepper`, writes steps; the RPCs serve them, the tree of the work shows them, and a Daive
 * started again on the same home reads them back. `Run.declared` lets a run whose definition is
 * gone still check its outputs.
 */

interface Restartable {
  readonly home: string
  readonly workspace: string
  readonly daive: ReturnType<typeof TestApp>
}

/** A home with the repository `api` added as a workspace by a first Daive that then stops. */
const withHome = <A, E, R>(test: (restartable: Restartable) => Effect.Effect<A, E, R>) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const root = yield* fs.realPath(yield* fs.makeTempDirectoryScoped({ prefix: "daive-steps-" }))
    const home = `${root}/home`
    yield* fs.makeDirectory(`${home}/user-home`, { recursive: true })
    yield* makeRepo(`${home}/user-home`, "api").pipe(Effect.provide(WorkspacePortsAt(root)))
    const daive = TestApp({ home })
    const workspace = yield* Effect.gen(function* () {
      const client = yield* coreClient
      return (yield* client.AddWorkspace({ path: "~/api" })).id
    }).pipe(Effect.provide(daive), Effect.scoped)
    return yield* test({ home, workspace, daive })
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer))

const ANSWER: OutputSpec = {
  name: "answer",
  type: "string",
  label: literal("Answer"),
  description: "The answer.",
}

const definition = (name: string, outputs: ReadonlyArray<OutputSpec> = []): ActionDef => ({
  name,
  label: literal(name),
  description: literal(name),
  inputs: [],
  outputs,
  bindings: [{ kind: WORKSPACE_KIND }],
  effects: "read",
  issues: [],
})

type Body = ActionKind["start"]

/** Registers the kind `stepper`, its actions `definitions`, each run by its body in `bodies`. */
const registerStepper = (
  definitions: ReadonlyArray<ActionDef>,
  bodies: Readonly<Record<string, Body>>,
  more: Partial<Pick<ActionKind, "reattach">> = {},
) =>
  Effect.gen(function* () {
    yield* (yield* Catalog).registerActionKind("stepper", {
      kind: "stepper",
      label: literal("Stepper"),
      definitions: Stream.concat(Stream.make(definitions), Stream.never),
      start: (scope) => bodies[scope.run.subject.name]?.(scope) ?? Effect.void,
      ...more,
    })
  })

/** Launches `stepper:<name>` on the workspace as the dialog would. */
const launch = (workspace: string, name: string) =>
  Effect.gen(function* () {
    const client = yield* coreClient
    const subject: Subject = { kind: "stepper", name }
    const snapshot = yield* first(client.WatchCatalog(), (it: CatalogSnapshot) =>
      it.launchables.some((one) => subjectKey(one.subject) === subjectKey(subject)),
    )
    const launchable = snapshot.launchables.find(
      (one) => subjectKey(one.subject) === subjectKey(subject),
    )
    if (launchable === undefined) return yield* Effect.die("unknown subject")
    const found = yield* client.ListTargets({ refs: [{ kind: WORKSPACE_KIND, id: workspace }] })
    const planned = plan({
      launchable,
      targets: found.flatMap((it: TargetLookup) => (it._tag === "Found" ? [it.snapshot] : [])),
      kinds: snapshot.targetKinds,
      workspaces: yield* first(client.WatchWorkspaces()),
      reads: {},
      choices: NO_CHOICES,
    })
    if (planned.request === null) return yield* Effect.die(JSON.stringify(planned.needs))
    return (yield* client.Launch({ request: planned.request })).run.id
  })

const runWhen = (id: string, when: (run: Run) => boolean = () => true) =>
  Effect.flatMap(coreClient, (client) =>
    first(client.WatchRun({ id }), when).pipe(Effect.timeout("15 seconds")),
  )

const ended = (run: Run) =>
  run.status === "succeeded" || run.status === "failed" || run.status === "interrupted"

const onDisk = (home: string, id: string, when: (run: Run) => boolean) =>
  eventually(
    Effect.sync(
      () => (JSON.parse(readFileSync(`${home}/runs/${id}.json`, "utf8")) as { run: Run }).run,
    ),
    when,
  )

const head = (key: string, more: Partial<RunStepHead> = {}): RunStepHead => ({
  key,
  parent: null,
  title: literal(`Step ${key}`),
  detail: null,
  state: "working",
  run: null,
  startedAt: 1,
  endedAt: null,
  error: null,
  print: "p",
  keptFrom: null,
  costUsd: null,
  took: null,
  seen: null,
  ...more,
})

/** Writes a review, then an `each` of two items, the first done. */
const writesSteps: Body = (scope) =>
  Effect.gen(function* () {
    yield* scope.steps.put(head("review"))
    yield* scope.steps.values("review", "inputs", { text: { value: "Look", trust: "own" } })
    yield* scope.steps.put(head("review", { state: "done", endedAt: 2 }))
    yield* scope.steps.values("review", "outputs", { findings: { value: 4, trust: "own" } })
    yield* scope.steps.put(head("fix", { state: "waiting" }))
    yield* scope.steps.put(head("fix[0].do", { parent: "fix", state: "done", endedAt: 3 }))
    yield* scope.steps.put(head("fix[1].do", { parent: "fix" }))
    const all = yield* scope.steps.all
    assert.deepStrictEqual([...all.keys()], ["review", "fix", "fix[0].do", "fix[1].do"])
    assert.deepStrictEqual(yield* scope.steps.read("review"), {
      inputs: { text: { value: "Look", trust: "own" } },
      outputs: { findings: { value: 4, trust: "own" } },
    })
  }).pipe(Effect.orDie)

/** The heads `WatchRunSteps` sends first for `run`. */
const stepsOf = (run: string) =>
  Effect.gen(function* () {
    const client = yield* coreClient
    const change = yield* first(client.WatchRunSteps({ run }))
    assert.isTrue(change.reset)
    return keyedAfter(new Map<string, RunStepView>(), change)
  })

/** The nodes of the tree of the work under the run `run`, once `when` holds of them. */
const workOf = (run: string, when: (nodes: ReadonlyMap<string, WorkNode>) => boolean) =>
  Effect.gen(function* () {
    const client = yield* coreClient
    return yield* client.WatchWork({ root: { _tag: "Run", id: run } }).pipe(
      Stream.scan((): ReadonlyMap<string, WorkNode> => new Map(), keyedAfter),
      Stream.filter(when),
      Stream.runHead,
      Effect.timeout("15 seconds"),
      Effect.map((found) => (found._tag === "Some" ? found.value : new Map<string, WorkNode>())),
    )
  })

describe("the step journal of a run", () => {
  it.live(
    "a kind writes steps: the RPCs serve them, the tree shows them, and they come back after a restart",
    () =>
      withHome(({ workspace, daive }) =>
        Effect.gen(function* () {
          const id = yield* Effect.gen(function* () {
            const client = yield* coreClient
            yield* registerStepper([definition("work")], { work: writesSteps })
            const id = yield* launch(workspace, "work")
            const done = yield* runWhen(id, ended)
            assert.strictEqual(done.status, "succeeded", JSON.stringify(done.error))

            const views = yield* stepsOf(id)
            assert.deepStrictEqual([...views.keys()], ["review", "fix", "fix[0].do", "fix[1].do"])
            assert.deepStrictEqual(views.get("fix")?.progress, { done: 1, failed: 0, total: 2 })
            assert.strictEqual(views.get("review")?.state, "done")

            const read = yield* client.ReadRunStep({ run: id, key: "review" })
            assert.strictEqual(read.head.state, "done")
            assert.deepStrictEqual(read.values.outputs, { findings: { value: 4, trust: "own" } })
            const none = yield* Effect.flip(client.ReadRunStep({ run: id, key: "none" }))
            assert.strictEqual(keyOf(none), "core.run.steps.unknownStep")
            const unknown = yield* Effect.flip(client.ReadRunStep({ run: "nope", key: "review" }))
            assert.strictEqual(keyOf(unknown), "core.run.unknown")

            const nodes = yield* workOf(id, (all) => all.has(`step:${id}/fix[1].do`))
            assert.strictEqual(nodes.get(`step:${id}/review`)?.state, "done")
            assert.strictEqual(nodes.get(`step:${id}/fix[1].do`)?.parent, `step:${id}/fix`)
            assert.deepStrictEqual(nodes.get(`step:${id}/fix`)?.progress, { done: 1, total: 2 })
            return id
          }).pipe(Effect.provide(daive), Effect.scoped)

          // Started again on the same home: the heads are read back.
          yield* Effect.gen(function* () {
            const views = yield* stepsOf(id)
            assert.deepStrictEqual([...views.keys()], ["review", "fix", "fix[0].do", "fix[1].do"])
            const nodes = yield* workOf(id, (all) => all.has(`step:${id}/review`))
            assert.deepStrictEqual(nodes.get(`step:${id}/review`)?.title, literal("Step review"))
            const read = yield* (yield* coreClient).ReadRunStep({ run: id, key: "review" })
            assert.deepStrictEqual(read.values.inputs, { text: { value: "Look", trust: "own" } })
          }).pipe(Effect.provide(daive), Effect.scoped)
        }),
      ),
  )

  it.live(
    "a run reads the heads and the values of another run I launched, never of an unknown one",
    () =>
      withHome(({ workspace, daive }) =>
        Effect.gen(function* () {
          const earlier: { id: string | null } = { id: null }
          const reads: Body = (scope) =>
            Effect.gen(function* () {
              const other = earlier.id ?? "none"
              const heads = yield* scope.steps.of(other)
              assert.deepStrictEqual([...heads.keys()], ["review", "fix", "fix[0].do", "fix[1].do"])
              assert.deepStrictEqual(yield* scope.steps.valuesOf(other, "review"), {
                inputs: { text: { value: "Look", trust: "own" } },
                outputs: { findings: { value: 4, trust: "own" } },
              })
              assert.deepStrictEqual(yield* scope.steps.valuesOf(other, "fix"), {})
              const unknown = yield* Effect.flip(scope.steps.valuesOf("nope", "review"))
              assert.strictEqual(keyOf(unknown), "core.run.unknown")
            }).pipe(Effect.orDie)
          yield* registerStepper([definition("work"), definition("reads")], {
            work: writesSteps,
            reads,
          })
          earlier.id = yield* launch(workspace, "work")
          assert.strictEqual((yield* runWhen(earlier.id, ended)).status, "succeeded")
          const reader = yield* runWhen(yield* launch(workspace, "reads"), ended)
          assert.strictEqual(reader.status, "succeeded", JSON.stringify(reader.error))
          assert.isFalse(reader.readOutside)
        }).pipe(Effect.provide(daive), Effect.scoped),
      ),
  )

  it.live(
    "a run that reads a value another run read outside is marked as having read outside",
    () =>
      withHome(({ workspace, daive }) =>
        Effect.gen(function* () {
          const earlier: { id: string | null } = { id: null }
          const readsOutside: Body = (scope) =>
            Effect.gen(function* () {
              yield* scope.steps.put(head("read"))
              yield* scope.steps.values("read", "outputs", {
                title: { value: "Written by someone else", trust: "outside" },
              })
              yield* scope.steps.put(head("read", { state: "done", endedAt: 2 }))
            }).pipe(Effect.orDie)
          const keeps: Body = (scope) =>
            Effect.asVoid(scope.steps.valuesOf(earlier.id ?? "none", "read")).pipe(Effect.orDie)
          yield* registerStepper([definition("reads-outside"), definition("keeps")], {
            "reads-outside": readsOutside,
            keeps,
          })
          earlier.id = yield* launch(workspace, "reads-outside")
          assert.strictEqual((yield* runWhen(earlier.id, ended)).status, "succeeded")
          const keeper = yield* runWhen(yield* launch(workspace, "keeps"), ended)
          assert.strictEqual(keeper.status, "succeeded", JSON.stringify(keeper.error))
          assert.isTrue(keeper.readOutside)
        }).pipe(Effect.provide(daive), Effect.scoped),
      ),
  )

  it.live(
    "a run whose definition is gone still checks its outputs; one whose journal it cannot read fails, with why",
    () =>
      withHome(({ home, workspace, daive }) =>
        Effect.gen(function* () {
          const waits: Body = (scope) =>
            Effect.andThen(
              scope.wait({ id: "world", reason: literal("Later"), forMe: false }),
              Effect.never,
            )
          const [kept, broken] = yield* Effect.gen(function* () {
            yield* registerStepper(
              [definition("answers", [ANSWER]), definition("broken", [ANSWER])],
              { answers: waits, broken: waits },
            )
            const kept = yield* launch(workspace, "answers")
            const broken = yield* launch(workspace, "broken")
            for (const id of [kept, broken]) {
              const waiting = yield* onDisk(home, id, (it) => it.status === "waiting")
              assert.deepStrictEqual(waiting.declared, [ANSWER])
            }
            return [kept, broken] as const
          }).pipe(Effect.provide(daive), Effect.scoped)
          // A line a newer Daive would write.
          appendFileSync(`${home}/runs/${broken}.steps.jsonl`, '{"v":2,"key":"x"}\n')

          yield* Effect.gen(function* () {
            // Back without either definition: the run keeps what it declared.
            yield* registerStepper(
              [definition("other")],
              {},
              {
                reattach: (scope) =>
                  Effect.andThen(scope.output("answer", "42"), scope.unwait("world")),
              },
            )
            const done = yield* runWhen(kept, ended)
            assert.strictEqual(done.status, "succeeded", JSON.stringify(done.error))
            assert.deepStrictEqual(done.outputs, { answer: "42" })

            const failed = yield* runWhen(broken, ended)
            assert.strictEqual(failed.status, "failed")
            assert.strictEqual(
              failed.error !== null && "key" in failed.error ? failed.error.key : null,
              "core.run.steps.unknownVersion",
            )
            const refused = yield* Effect.flip(
              Stream.runHead((yield* coreClient).WatchRunSteps({ run: broken })),
            )
            assert.strictEqual(keyOf(refused), "core.run.steps.unknownVersion")
          }).pipe(Effect.provide(daive), Effect.scoped)
        }),
      ),
  )
})
