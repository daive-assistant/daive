import { fileURLToPath } from "node:url"
import {
  coreClient,
  pluginClient,
  saveSecret,
  serveFake,
  TestApp,
  until,
} from "@daive/sandbox/testing"
import {
  type CatalogSnapshot,
  isEnded,
  LAUNCH_MANY_AT_MOST,
  type LaunchRequest,
  plan,
  type Run,
  type RunSummary,
  subjectKey,
  type TargetLookup,
  type TargetRef,
  WORKSPACE_KIND,
  type Workspace,
} from "@daive/sdk/contracts"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import { Effect, FileSystem } from "effect"
import linear from "../src/sandbox/index.ts"
import { FAKE_KEY, FakeLinear, initialWorld, WORLD_KEY } from "../src/sandbox/world.ts"
import { ISSUE_KIND, type IssuesPage, LinearPlugin, type LinearState } from "../src/shared/index.ts"

/**
 * A session still under way whose run left the last 500 runs the core gives a plugin: its run is
 * read again on its own (`Runs.get`), so that its issue keeps its session, however many runs came
 * after. Measured with 500 runs that change after it.
 */

/** The plugin's folder, as a project lists it. */
const PLUGIN = fileURLToPath(new URL("..", import.meta.url))
/** A plugin whose `noop` ends at once and whose `keep` opens a session of its run on an issue. */
const CALLER = fileURLToPath(new URL("./fixtures/caller", import.meta.url))

/** How many runs come after the one on `ENG-31`: all the core gives a plugin. */
const AFTER = 500

/** How long those runs may take: the setting of the test, not what it measures, on a slow machine. */
const RUNS_WITHIN = "3 minutes"

/** How long the list may take to show the last run, the 500 before it done. */
const LIST_WITHIN_MS = 3_000

const ENG_31: TargetRef = { kind: ISSUE_KIND, id: "issue-eng-31" }
const ENG_7: TargetRef = { kind: ISSUE_KIND, id: "issue-eng-7" }

const readyOf = (state: LinearState) => (state._tag === "Ready" ? state : null)

const sessionsOf = (page: IssuesPage, key: string) =>
  page.items.find((one) => one.issue.key === key)?.work.sessions ?? []

describe("a session whose run left the last 500 runs", () => {
  it.live(
    "keeps its issue's session, read again on its own, and the list follows at once",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const root = yield* fs.realPath(yield* fs.makeTempDirectoryScoped({ prefix: "L-" }))
        const home = `${root}/home`
        yield* fs.makeDirectory(`${home}/user-home/api`, { recursive: true })
        yield* Effect.gen(function* () {
          const fake = yield* serveFake(linear)
          yield* fake.store.ref(WORLD_KEY, FakeLinear, () => initialWorld(Date.now()))
          const core = yield* coreClient
          yield* core.SetPluginSettings({
            plugin: "linear",
            values: { url: `${fake.url}/graphql` },
          })
          yield* saveSecret({ owner: "linear", name: "apiKey", value: FAKE_KEY })
          const plugin = yield* pluginClient(LinearPlugin)
          yield* until(plugin.WatchLinear(), (state) => {
            const ready = readyOf(state)
            return ready !== null && ready.sync.phase === "live" && ready.sync.copied === 60
          })
          const { id: workspace } = yield* core.AddWorkspace({ path: "~/api" })
          const workspaces = yield* until(core.WatchWorkspaces(), (all: ReadonlyArray<Workspace>) =>
            all.some((one) => one.id === workspace),
          )

          /** The request of the caller's `name` on `target`, in the folder `api`. */
          const requestOf = (name: "noop" | "keep", target: TargetRef) =>
            Effect.gen(function* () {
              const subject = `caller:${name}`
              const snapshot = yield* until(core.WatchCatalog(), (it: CatalogSnapshot) =>
                it.launchables.some((one) => subjectKey(one.subject) === subject),
              )
              const launchable = snapshot.launchables.find(
                (one) => subjectKey(one.subject) === subject,
              )
              if (launchable === undefined) return yield* Effect.die(`no ${subject}`)
              const found = yield* core.ListTargets({ refs: [target] })
              const planned = plan({
                launchable,
                targets: found.flatMap((it: TargetLookup) =>
                  it._tag === "Found" ? [it.snapshot] : [],
                ),
                kinds: snapshot.targetKinds,
                workspaces,
                reads: {},
                choices: { inputs: {}, workspace },
              })
              if (planned.request === null) return yield* Effect.die(JSON.stringify(planned.needs))
              return planned.request
            })

          // A run on ENG-31 opens its session, which stays.
          const kept = yield* core.Launch({ request: yield* requestOf("keep", ENG_31) })
          const first = yield* until(
            plugin.WatchIssues({ view: "all", filter: "" }),
            (page) => sessionsOf(page, "ENG-31").length === 1,
          )
          const session = sessionsOf(first, "ENG-31")[0]?.id

          // Then 500 runs that change, in batches: ENG-31's run leaves the last 500.
          const noop = yield* requestOf("noop", { kind: WORKSPACE_KIND, id: workspace })
          const launched: Array<string> = []
          for (let left = AFTER; left > 0; left -= LAUNCH_MANY_AT_MOST) {
            const requests: ReadonlyArray<LaunchRequest> = Array.from(
              { length: Math.min(left, LAUNCH_MANY_AT_MOST) },
              () => noop,
            )
            const made = yield* core.LaunchMany({ requests, start: { _tag: "InTurn" } })
            assert.deepStrictEqual(made.refused, [])
            launched.push(...made.launched)
          }
          assert.strictEqual(launched.length, AFTER)
          // Each followed on its own, to its end: a watch of the 510 has them all sent again, and
          // read again here, at each of their two thousand changes.
          yield* Effect.forEach(
            launched,
            (id) => until(core.WatchRun({ id }), (run: Run) => isEnded(run.status), RUNS_WITHIN),
            { discard: true },
          )

          // The last run, on ENG-7: once the list shows it, it read the 500 before it.
          const startedAt = Date.now()
          const last = yield* core.Launch({ request: yield* requestOf("keep", ENG_7) })
          const page = yield* until(
            plugin.WatchIssues({ view: "all", filter: "" }),
            (page) => sessionsOf(page, "ENG-7").length === 1,
          )
          const tookMs = Date.now() - startedAt
          const window = yield* until(core.WatchRuns({ limit: AFTER }), () => true)
          assert.isFalse(window.some((one: RunSummary) => one.id === kept.run.id))
          assert.isTrue(window.some((one: RunSummary) => one.id === last.run.id))
          // ENG-31 still has its session: its run was read again on its own.
          assert.deepStrictEqual(
            sessionsOf(page, "ENG-31").map((one) => one.id),
            [session],
          )
          yield* Effect.log(`linear: the list showed the run after ${AFTER} others in ${tookMs} ms`)
          assert.isBelow(tookMs, LIST_WITHIN_MS, `the list took ${tookMs} ms after ${AFTER} runs`)
        }).pipe(Effect.provide(TestApp({ home, plugins: [PLUGIN, CALLER] })))
      }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
    300_000,
  )
})
