import {
  activityOf,
  type CatalogSnapshot,
  literal,
  NO_CHOICES,
  plan,
  type RunSummary,
  type Session,
  type Subject,
  sessionSummaryOf,
  subjectKey,
  type TargetActivity,
  type TargetLookup,
  type Workspace,
} from "@daive/sdk/contracts"
import { conversation, step } from "@daive/sdk/sandbox"
import type { ActionKind, TargetKind } from "@daive/sdk/server"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it, vi } from "@effect/vitest"
import { Duration, Effect, FileSystem, Stream } from "effect"
import { Catalog } from "../../../src/server/catalog/index.ts"
import { coreClient, TestApp } from "../../../src/testing/index.ts"
import { first } from "../../helpers.ts"
import { WorkspacePortsAt } from "../workspaces/ports.ts"
import { makeRepo } from "../workspaces/repos.ts"

// Real git on a real repository: slower than the default 5 s when the machine is busy.
vi.setConfig({ testTimeout: 60_000 })

/** Claude asks me one question, then waits for my answer. */
const ASKS = conversation("asks-a-question", {
  turns: [
    [
      step.say("Before I start, one question."),
      step.askQuestion(
        [
          {
            question: "Which branch should I start from?",
            header: "Base",
            options: [{ label: "main" }, { label: "develop" }],
          },
        ],
        [step.say("Noted: {answers}.")],
      ),
    ],
  ],
})

/** A thing of the test plugin `probe`, in the workspace the test added. */
const thingKind = (workspace: string): TargetKind<{ readonly id: string }> => ({
  kind: "thing",
  label: literal("Thing"),
  plural: literal("Things"),
  trust: "own",
  fields: {},
  identify: ({ id }) => ({
    id,
    label: `thing#${id}`,
    title: `Thing ${id}`,
    url: null,
    href: null,
    name: `thing-${id}`,
  }),
  values: () => ({}),
  resolve: (id) => Effect.succeed({ id }),
  workspaceFor: () => ({ _tag: "Found", workspace }),
})

const THING = { kind: "probe.thing", id: "1" } as const
const OPEN: Subject = { kind: "probe", name: "open" }

/**
 * The kind `probe`: `open` opens one session, sends it its first message, and ends there, as the
 * core's `session` action does: its live session is what keeps the thing busy.
 */
const probeKind: ActionKind = {
  kind: "probe",
  label: literal("Probe"),
  definitions: Stream.concat(
    Stream.make([
      {
        name: "open",
        label: literal("open"),
        description: literal("open"),
        inputs: [],
        outputs: [],
        bindings: [{ kind: "probe.thing" }],
        effects: "read",
        issues: [],
      },
    ]),
    Stream.never,
  ),
  start: (scope) =>
    Effect.orDie(
      Effect.gen(function* () {
        const session = yield* scope.openSession({ permissionMode: "default" })
        yield* session.send("/conversation asks-a-question")
      }),
    ),
}

const withApp = <A, E, R>(test: Effect.Effect<A, E, R>) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const root = yield* fs.realPath(
      yield* fs.makeTempDirectoryScoped({ prefix: "daive-activity-rpc-" }),
    )
    yield* fs.makeDirectory(`${root}/home/user-home`, { recursive: true })
    yield* makeRepo(`${root}/home/user-home`, "api").pipe(Effect.provide(WorkspacePortsAt(root)))
    return yield* Effect.gen(function* () {
      const client = yield* coreClient
      const { id } = yield* client.AddWorkspace({ path: "~/api" })
      const catalog = yield* Catalog
      yield* catalog.registerTargetKind("probe", thingKind(id))
      yield* catalog.registerActionKind("probe", probeKind)
      return yield* test
    }).pipe(Effect.provide(TestApp({ home: `${root}/home`, conversations: [ASKS] })))
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer))

/** The request the launch dialog would send for `open` on the thing, planned as it plans. */
const requestForOpen = Effect.gen(function* () {
  const client = yield* coreClient
  const snapshot = yield* first(client.WatchCatalog(), (it: CatalogSnapshot) =>
    it.launchables.some((one) => subjectKey(one.subject) === subjectKey(OPEN)),
  )
  const launchable = snapshot.launchables.find(
    (one) => subjectKey(one.subject) === subjectKey(OPEN),
  )
  if (launchable === undefined) return yield* Effect.die("unknown subject")
  const found = yield* client.ListTargets({ refs: [THING] })
  const workspaces: ReadonlyArray<Workspace> = yield* first(client.WatchWorkspaces())
  const planned = plan({
    launchable,
    targets: found.flatMap((it: TargetLookup) => (it._tag === "Found" ? [it.snapshot] : [])),
    kinds: snapshot.targetKinds,
    workspaces,
    reads: {},
    choices: NO_CHOICES,
  })
  if (planned.request === null) return yield* Effect.die(JSON.stringify(planned.needs))
  return planned.request
})

/**
 * The thing's activity as the web computes it, from what `WatchRuns` and `WatchSessions` send,
 * each time either changes.
 */
const thingActivity = Effect.gen(function* () {
  const client = yield* coreClient
  return Stream.zipLatest(
    client.WatchRuns({ limit: 500 }),
    client.WatchSessions(),
  ).pipe(
    Stream.map(
      ([runs, sessions]: readonly [ReadonlyArray<RunSummary>, ReadonlyArray<Session>]) =>
        activityOf(runs, sessions.map(sessionSummaryOf)).get("probe.thing:1") ?? null,
    ),
  )
})

describe("the activity of a target", () => {
  it.live("is waiting, on my answer, once the session its run opened asks a question", () =>
    withApp(
      Effect.gen(function* () {
        const client = yield* coreClient
        const activity = yield* thingActivity
        const { run } = yield* client.Launch({ request: yield* requestForOpen })

        const waiting = yield* first(
          activity,
          (one: TargetActivity | null) => one?.activity === "waiting",
        ).pipe(Effect.timeout(Duration.seconds(2)))
        assert.strictEqual(waiting?.waitingFor, "question")
        assert.deepStrictEqual(waiting?.runs, [run.id])
        assert.lengthOf(waiting?.sessions ?? [], 1)

        // Its run ended once its first message left: the session alone keeps the thing waiting.
        const runs = yield* first(client.WatchRuns({ limit: 10 }))
        assert.strictEqual(runs.find((one) => one.id === run.id)?.status, "succeeded")
      }),
    ),
  )
})
