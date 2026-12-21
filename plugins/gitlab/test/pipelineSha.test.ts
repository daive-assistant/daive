import { fileURLToPath } from "node:url"
import { coreClient, pluginClient, TestApp, until } from "@daive/sandbox/testing"
import {
  type CatalogSnapshot,
  dataSourceId,
  isEnded,
  plan,
  type Run,
  subjectKey,
  type TargetLookup,
  type TargetRef,
  WORKSPACE_KIND,
  type Workspace,
} from "@daive/sdk/contracts"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import { Effect, FileSystem, Redacted, SubscriptionRef } from "effect"
import { commitsPushed, pipelineFails, pipelinePasses, pipelineRuns } from "../src/sandbox/cues.ts"
import { FAKE_TOKEN } from "../src/sandbox/world.ts"
import type { GitLabState } from "../src/shared/index.ts"
import { GitLabPlugin } from "../src/shared/plugin.ts"
import { fakeGitLab } from "./fakeGitLab.ts"

/**
 * `pipeline_sha`, the commit the head pipeline of a merge request ran on: read by the sync from
 * `head_pipeline.sha` with no request of its own, exposed by the kind, moved by the fake's cues,
 * and the value a catalog resolve gives right after a run read the row again (`refreshRow`).
 */

const PLUGIN = fileURLToPath(new URL("..", import.meta.url))
/** Its action `refreshed` reads a merge request again and says what the catalog then resolves. */
const CALLER = fileURLToPath(new URL("./fixtures/caller", import.meta.url))

const SYNCED = dataSourceId("gitlab", "synced", "all")
const KIND = "gitlab.merge_request"
/** `team/api!42`, mine. */
const MR_42: TargetRef = { kind: KIND, id: "1042" }

const mineOf = (state: GitLabState) =>
  state._tag === "Ready" ? (state.views.find((one) => one.view.id === "mine")?.items ?? []) : []

const connect = (url: string) =>
  Effect.gen(function* () {
    const core = yield* coreClient
    yield* core.SetPluginSettings({ plugin: "gitlab", values: { url } })
    yield* core.SetPluginSecret({
      plugin: "gitlab",
      name: "token",
      value: Redacted.make(FAKE_TOKEN),
    })
    const gitlab = yield* pluginClient(GitLabPlugin)
    yield* until(gitlab.WatchMergeRequestViews(), (state) => mineOf(state).length > 0)
    yield* until(core.WatchTargets({ refs: [MR_42] }), (all: ReadonlyArray<TargetLookup>) =>
      all.every((one) => one._tag === "Found"),
    )
  })

/**
 * The `pipeline_sha` the catalog gives `team/api!42` once it is `want` (`undefined`: now), and its
 * pipeline's status is `status` (`undefined`: any).
 */
const shaOfTarget = (want?: string | null, status?: string) =>
  Effect.gen(function* () {
    const core = yield* coreClient
    const found = yield* until(
      core.WatchTargets({ refs: [MR_42] }),
      (all: ReadonlyArray<TargetLookup>) =>
        all.every(
          (one) =>
            one._tag === "Found" &&
            (want === undefined || one.snapshot.values.pipeline_sha === want) &&
            (status === undefined || one.snapshot.values.pipeline === status),
        ),
    )
    const [first] = found
    return first?._tag === "Found" ? first.snapshot.values.pipeline_sha : undefined
  })

/** What the fake says is the head pipeline's commit of `team/api!42`. */
const worldSha = (fake: Effect.Success<typeof fakeGitLab>) =>
  Effect.map(
    SubscriptionRef.get(fake.world),
    (world) => world.mergeRequests.find((one) => one.id === 1042)?.pipeline?.sha ?? null,
  )

/** The head commit of `team/api!42` in the fake: its newest. */
const headOf = (fake: Effect.Success<typeof fakeGitLab>) =>
  Effect.map(
    SubscriptionRef.get(fake.world),
    (world) => world.mergeRequests.find((one) => one.id === 1042)?.commits?.[0]?.sha ?? null,
  )

describe("pipeline_sha, a field of the merge request kind", () => {
  it.live("is declared with its label, read from the sync with no request of its own", () =>
    Effect.gen(function* () {
      const fake = yield* fakeGitLab
      yield* connect(fake.url)
      const core = yield* coreClient
      const snapshot = yield* until(core.WatchCatalog(), (it: CatalogSnapshot) =>
        it.targetKinds.some((kind) => kind.kind === KIND),
      )
      const field = snapshot.targetKinds
        .find((one) => one.kind === KIND)
        ?.fields.find((one) => one.name === "pipeline_sha")
      assert.strictEqual(field?.type, "string")
      assert.isFalse(field?.lazy)
      assert.strictEqual(
        field?.label !== undefined && "key" in field.label ? field.label.key : null,
        "gitlab.field.pipelineSha",
      )

      // The commit of the head pipeline the fake serves, exposed by the catalog.
      const expected = yield* worldSha(fake)
      assert.isString(expected)
      assert.strictEqual(yield* shaOfTarget(), expected)

      // The sync gets it from the list of merge requests: no read of a pipeline for it.
      assert.isFalse(fake.requests.some((one) => /\/pipelines/.test(one.url)))
      assert.isTrue(fake.requests.some((one) => /\/merge_requests/.test(one.url)))
    }).pipe(Effect.provide(TestApp({ plugins: [PLUGIN] })), Effect.scoped),
  )

  it.live("is the head commit a new pipeline runs on, and stays while that pipeline ends", () =>
    Effect.gen(function* () {
      const fake = yield* fakeGitLab
      yield* connect(fake.url)
      const core = yield* coreClient
      const first = yield* shaOfTarget()

      // The commits are pushed, GitLab has not made a pipeline of them yet.
      yield* fake.change((world, now) => commitsPushed(world, now))
      yield* core.RefreshDataSource({ id: SYNCED })
      assert.strictEqual(yield* shaOfTarget(), first)
      assert.strictEqual(yield* worldSha(fake), first)
      const pushed = yield* headOf(fake)
      assert.notStrictEqual(pushed, first)

      // Its pipeline then runs on the pushed commit, and passes on that same commit.
      yield* fake.change((world, now) => pipelineRuns(world, now))
      yield* core.RefreshDataSource({ id: SYNCED })
      assert.strictEqual(yield* worldSha(fake), pushed)
      assert.strictEqual(yield* shaOfTarget(pushed, "running"), pushed)

      yield* fake.change((world, now) => pipelinePasses(world, now))
      yield* core.RefreshDataSource({ id: SYNCED })
      assert.strictEqual(yield* worldSha(fake), pushed)
      assert.strictEqual(yield* shaOfTarget(undefined, "success"), pushed)

      // It fails again with no push in between: the same commit's pipeline, the same value.
      yield* fake.change((world, now) => pipelineFails(world, now))
      yield* core.RefreshDataSource({ id: SYNCED })
      assert.strictEqual(yield* worldSha(fake), pushed)
      assert.strictEqual(yield* shaOfTarget(undefined, "failed"), pushed)
    }).pipe(Effect.provide(TestApp({ plugins: [PLUGIN] })), Effect.scoped),
  )

  it.live("is what the catalog resolves right after a run read the row again", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const root = yield* fs.realPath(yield* fs.makeTempDirectoryScoped({ prefix: "G-" }))
      const home = `${root}/home`
      yield* fs.makeDirectory(`${home}/user-home/api`, { recursive: true })
      yield* Effect.gen(function* () {
        const fake = yield* fakeGitLab
        yield* connect(fake.url)
        const core = yield* coreClient
        const { id: workspace } = yield* core.AddWorkspace({ path: "~/api" })
        yield* until(core.WatchWorkspaces(), (all: ReadonlyArray<Workspace>) =>
          all.some((one) => one.id === workspace),
        )
        const first = yield* shaOfTarget()

        const refreshed = (target: string) =>
          Effect.gen(function* () {
            const snapshot = yield* until(core.WatchCatalog(), (it: CatalogSnapshot) =>
              it.launchables.some((one) => subjectKey(one.subject) === "caller:refreshed"),
            )
            const launchable = snapshot.launchables.find(
              (one) => subjectKey(one.subject) === "caller:refreshed",
            )
            if (launchable === undefined) return yield* Effect.die("no refreshed")
            const found = yield* core.ListTargets({
              refs: [{ kind: WORKSPACE_KIND, id: workspace }],
            })
            const workspaces = yield* until(core.WatchWorkspaces(), () => true)
            const planned = plan({
              launchable,
              targets: found.flatMap((it: TargetLookup) =>
                it._tag === "Found" ? [it.snapshot] : [],
              ),
              kinds: snapshot.targetKinds,
              workspaces,
              reads: {},
              choices: { inputs: { target }, workspace: null },
            })
            if (planned.request === null) return yield* Effect.die(JSON.stringify(planned.needs))
            const { run } = yield* core.Launch({ request: planned.request })
            const ended = yield* until(core.WatchRun({ id: run.id }), (it: Run) =>
              isEnded(it.status),
            )
            assert.strictEqual(ended.status, "succeeded", JSON.stringify(ended.error))
            return JSON.parse(String(ended.outputs.result)) as {
              held: boolean
              resolved: Record<string, unknown> | null
            }
          })

        // GitLab moved; the sync has not read it yet. The run reads the row, then resolves it.
        yield* fake.change((world, now) => pipelineRuns(commitsPushed(world, now), now))
        const now = (yield* worldSha(fake)) as string
        assert.notStrictEqual(now, first)
        assert.strictEqual(now, yield* headOf(fake))
        const result = yield* refreshed(MR_42.id)
        assert.isTrue(result.held)
        assert.strictEqual(result.resolved?.pipeline_sha, now)
        assert.strictEqual(result.resolved?.pipeline, "running")

        // A row no instance holds: nothing is read, and the answer says so.
        const nothing = yield* refreshed("999999")
        assert.isFalse(nothing.held)
      }).pipe(Effect.provide(TestApp({ home, plugins: [PLUGIN, CALLER] })))
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )
})
