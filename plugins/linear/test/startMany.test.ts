import { fileURLToPath } from "node:url"
import { coreClient, pluginClient, SandboxTestApp, until } from "@daive/sandbox/testing"
import {
  type CatalogSnapshot,
  type LaunchPlan,
  plan,
  type ReadState,
  readKeyOf,
  subjectKey,
  type TargetLookup,
  type Workspace,
} from "@daive/sdk/contracts"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import { Effect, FileSystem } from "effect"
import { ISSUE_KIND, type IssueItem, LinearPlugin } from "../src/shared/index.ts"

/** The project of the example, whose sandbox these tests run (on a home of their own). */
const PROJECT = fileURLToPath(new URL("../../../examples/linear", import.meta.url))

/** `Start` on an issue: the core's isolated session. */
const START = "session:isolated"

describe("Start on the checked issues", () => {
  it.live(
    "six checked issues, Start: six runs of one group, each session started at once",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const home = yield* fs.realPath(
          yield* fs.makeTempDirectoryScoped({ prefix: "daive-linear-many-" }),
        )
        yield* Effect.gen(function* () {
          const core = yield* coreClient
          const linear = yield* pluginClient(LinearPlugin)
          const all = yield* until(
            linear.WatchIssues({ view: "all", filter: "" }),
            (page) => page.total === 60,
          )
          // The checked ones: six issues ready to start, in the order the list shows them.
          const checked = all.items.filter((one: IssueItem) => one.step === "ready").slice(0, 6)
          assert.strictEqual(checked.length, 6)
          const refs = checked.map((one) => ({ kind: ISSUE_KIND, id: one.issue.id }))

          const snapshot = yield* until(core.WatchCatalog(), (it: CatalogSnapshot) =>
            it.launchables.some((one) => subjectKey(one.subject) === START),
          )
          const launchable = snapshot.launchables.find((one) => subjectKey(one.subject) === START)
          if (launchable === undefined) return yield* Effect.die("Start is not launchable")
          const found = yield* core.ListTargets({ refs })
          const targets = found.flatMap((one: TargetLookup) =>
            one._tag === "Found" ? [one.snapshot] : [],
          )
          assert.strictEqual(targets.length, 6)
          const workspaces = yield* until(core.WatchWorkspaces(), (list) => list.length >= 2)
          const app = workspaces.find((one: Workspace) => one.name === "app")
          if (app === undefined) return yield* Effect.die("no folder app")

          // What the dialog does in batch mode: each target planned for itself, its reads made.
          const requests = []
          for (const target of targets) {
            let reads: Record<string, ReadState> = {}
            const planNow = (): LaunchPlan =>
              plan({
                launchable,
                targets: [target],
                kinds: snapshot.targetKinds,
                workspaces,
                reads,
                choices: { inputs: {}, workspace: app.id },
              })
            let planned = planNow()
            while (planned.reads.length > 0) {
              const asked = planned.reads
              const results = yield* core.ListLaunchReads({ reads: asked })
              reads = {
                ...reads,
                ...Object.fromEntries(results.map((one) => [one.key, one.state])),
                ...Object.fromEntries(
                  asked
                    .filter((one) => !results.some((result) => result.key === readKeyOf(one)))
                    .map((one) => [
                      readKeyOf(one),
                      { _tag: "Failed", reason: { literal: "" } } as const,
                    ]),
                ),
              }
              planned = planNow()
            }
            if (planned.request === null) return yield* Effect.die(JSON.stringify(planned.needs))
            requests.push(planned.request)
          }

          const made = yield* core.LaunchMany({ requests, start: { _tag: "InTurn" } })
          assert.strictEqual(made.launched.length, 6)
          assert.deepStrictEqual(made.refused, [])

          // Six runs of one group, each on its own issue.
          const runs = yield* until(
            core.WatchRuns({ limit: 50 }),
            (list) => list.filter((one) => one.group === made.group).length === 6,
          )
          const batch = runs.filter((one) => one.group === made.group)
          assert.deepStrictEqual([...batch.map((one) => one.id)].sort(), [...made.launched].sort())
          assert.deepStrictEqual(
            batch
              .flatMap((one) =>
                Object.values(one.targets)
                  .flat()
                  .map((ref) => ref.id),
              )
              .sort(),
            refs.map((ref) => ref.id).sort(),
          )

          // A session I open starts at once, the core's choice: no place of `runs.atOnce` holds it,
          // so none of the six waits in Up next. Each opens its session, which asks its question:
          // the six issues are in Needs me.
          const asking = yield* until(linear.WatchIssues({ view: "all", filter: "" }), (page) =>
            checked.every(
              (one) => page.items.find((it) => it.issue.id === one.issue.id)?.step === "needsMe",
            ),
          )
          assert.isFalse(asking.items.some((one) => one.step === "upNext"))
        }).pipe(Effect.provide(SandboxTestApp({ project: PROJECT, home, seed: "ready" })))
      }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
    120_000,
  )
})
