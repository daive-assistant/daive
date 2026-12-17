import { fileURLToPath } from "node:url"
import { coreClient, pluginClient, SandboxTestApp } from "@daive/sandbox/testing"
import {
  type CatalogSnapshot,
  NO_CHOICES,
  plan,
  type Run,
  type Session,
  subjectKey,
  type TargetLookup,
} from "@daive/sdk/contracts"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import { Effect, Option, Stream } from "effect"
import { type AgentDocument, AgentRpcs, DOCUMENT_VERSION } from "../src/shared/index.ts"

/** A project with this plugin and the GitLab plugin, whose sandbox the test runs. */
const PROJECT = fileURLToPath(new URL("./fixtures/team", import.meta.url))

/** `team/api!42` of the GitLab sandbox's fake, as the catalog names it. */
const MERGE_REQUEST = { kind: "gitlab.merge_request", id: "1042" } as const

/** An agent that reads a merge request: no input, nothing declared, Claude Code's default mode. */
const reviewer: AgentDocument = {
  version: DOCUMENT_VERSION,
  name: "look",
  label: "Look",
  description: "Looks at a merge request.",
  instructions: "Look at the merge request.",
  autonomy: "ask",
  inputs: [],
  bindings: [{ kind: MERGE_REQUEST.kind }],
}

/** The first element of `stream` that `test` accepts, within 20 s. */
const until = <A, E, R>(stream: Stream.Stream<A, E, R>, test: (a: A) => boolean) =>
  stream.pipe(
    Stream.filter(test),
    Stream.runHead,
    Effect.map(Option.getOrThrow),
    Effect.timeout("20 seconds"),
  )

describe("an agent launched on a merge request", () => {
  it.live(
    "opens a scripted session in the merge request's workspace and ends succeeded",
    () =>
      Effect.gen(function* () {
        yield* Effect.gen(function* () {
          const core = yield* coreClient
          const agents = yield* pluginClient("agents", AgentRpcs)
          yield* agents.SaveAgent({ document: reviewer, previous: null, base: null })

          // The agent is an action on the merge request, which is a target in the workspace `api`.
          const subject = { kind: "agent", name: reviewer.name }
          const snapshot = yield* until(core.WatchCatalog(), (it: CatalogSnapshot) =>
            it.launchables.some((one) => subjectKey(one.subject) === subjectKey(subject)),
          )
          const launchable = snapshot.launchables.find(
            (one) => subjectKey(one.subject) === subjectKey(subject),
          )
          const found = yield* until(
            core.WatchTargets({ refs: [MERGE_REQUEST] }),
            (all: ReadonlyArray<TargetLookup>) => all.every((one) => one._tag === "Found"),
          )
          const workspaces = yield* until(core.WatchWorkspaces(), (all) => all.length > 0)
          if (launchable === undefined) return yield* Effect.die("the agent is not launchable")
          const planned = plan({
            launchable,
            targets: found.flatMap((one) => (one._tag === "Found" ? [one.snapshot] : [])),
            kinds: snapshot.targetKinds,
            workspaces,
            reads: {},
            choices: NO_CHOICES,
          })
          if (planned.request === null) return yield* Effect.die(JSON.stringify(planned.needs))

          const { run } = yield* core.Launch({ request: planned.request })
          assert.deepStrictEqual(run.subject, subject)
          assert.deepStrictEqual(
            Object.values(run.targets)
              .flat()
              .map((one) => [one.kind, one.id, one.label]),
            [[MERGE_REQUEST.kind, MERGE_REQUEST.id, "team/api!42"]],
          )

          // Its session answers (scripted), and the agent's run ends with it.
          const done = yield* until(
            core.WatchRun({ id: run.id }),
            (one: Run) => one.status === "succeeded" || one.status === "failed",
          )
          assert.strictEqual(done.status, "succeeded")
          const [sessionId] = done.sessions
          const sessions = yield* until(core.WatchSessions(), (all: ReadonlyArray<Session>) =>
            all.some((one) => one.id === sessionId),
          )
          const session = sessions.find((one) => one.id === sessionId)
          assert.strictEqual(session?.run, run.id)
          assert.strictEqual(session?.permissionMode, "default")
          const workspace = workspaces.find((one) => one.id === done.placement.workspace)
          assert.strictEqual(session?.cwd, workspace?.path)
        }).pipe(Effect.provide(SandboxTestApp({ project: PROJECT, seed: "ready" })), Effect.scoped)
      }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
    60_000,
  )
})
