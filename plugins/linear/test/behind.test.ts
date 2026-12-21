import { readFileSync } from "node:fs"
import { join } from "node:path"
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
  type TargetRef,
  type Workspace,
} from "@daive/sdk/contracts"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import { Effect, Fiber, FileSystem } from "effect"
import { ISSUE_KIND, type IssueItem, LinearPlugin, type LinearState } from "../src/shared/index.ts"
import { gapChangeOf } from "../src/web/model/changes.ts"

/** The project of the example, whose sandbox these tests run (on a home of their own). */
const PROJECT = fileURLToPath(new URL("../../../examples/linear", import.meta.url))

/** `Start` on an issue: the core's isolated session. */
const START = "session:isolated"

const ENG_18: TargetRef = { kind: ISSUE_KIND, id: "issue-eng-18" }
const ENG_40 = "issue-eng-40"
const ENG_41: TargetRef = { kind: ISSUE_KIND, id: "issue-eng-41" }

/** Launches `Start` on `target` in the folder `app`, as the launch dialog does. */
const startOn = (target: TargetRef) =>
  Effect.gen(function* () {
    const core = yield* coreClient
    const snapshot = yield* until(core.WatchCatalog(), (it: CatalogSnapshot) =>
      it.launchables.some((one) => subjectKey(one.subject) === START),
    )
    const launchable = snapshot.launchables.find((one) => subjectKey(one.subject) === START)
    if (launchable === undefined) return yield* Effect.die("Start is not launchable")
    const found = yield* core.ListTargets({ refs: [target] })
    const targets = found.flatMap((one: TargetLookup) =>
      one._tag === "Found" ? [one.snapshot] : [],
    )
    const workspaces = yield* until(core.WatchWorkspaces(), (all) => all.length >= 2)
    const app = workspaces.find((one: Workspace) => one.name === "app")
    if (app === undefined) return yield* Effect.die("no folder app")
    const choices = { inputs: {}, workspace: app.id }
    let reads: Record<string, ReadState> = {}
    const planNow = (): LaunchPlan =>
      plan({ launchable, targets, kinds: snapshot.targetKinds, workspaces, reads, choices })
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
            .map((one) => [readKeyOf(one), { _tag: "Failed", reason: { literal: "" } } as const]),
        ),
      }
      planned = planNow()
    }
    if (planned.request === null) return yield* Effect.die(JSON.stringify(planned.needs))
    return (yield* core.Launch({ request: planned.request })).run
  })

const behindOf = (state: LinearState) => (state._tag === "Ready" ? state.behind : null)

const keysOf = (items: ReadonlyArray<IssueItem>) => items.map((one) => one.issue.key).toSorted()

describe("Linear is behind", () => {
  it.live(
    "two gaps seen, both updated, and the count falls to zero without reading again",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const home = yield* fs.realPath(
          yield* fs.makeTempDirectoryScoped({ prefix: "daive-linear-behind-" }),
        )
        yield* Effect.gen(function* () {
          const linear = yield* pluginClient(LinearPlugin)
          yield* until(linear.WatchIssues({ view: "all", filter: "" }), (page) => page.total === 60)

          // The seed's worktree of `ENG-40`'s branch: a guess that work started, never checked.
          const guessed = yield* until(linear.WatchBehind(), (items) =>
            items.some((one) => one.issue.id === ENG_40),
          )
          const gap40 = guessed.find((one) => one.issue.id === ENG_40)?.gap
          assert.strictEqual(gap40?.kind, "start")
          assert.strictEqual(gap40?.to?.name, "In Progress")
          assert.isFalse(gap40?.certain)
          // Ignored: silent as long as it stays the same, kept in the plugin's data.
          yield* linear.IgnoreGaps({
            items: [{ id: ENG_40, kind: "start", to: gap40?.to?.id ?? "" }],
          })
          yield* until(linear.WatchBehind(), (items) =>
            items.every((one) => one.issue.id !== ENG_40),
          )
          const ignored = JSON.parse(
            readFileSync(join(home, "data", "linear", "ignored.json"), "utf8"),
          )
          assert.deepStrictEqual(ignored, {
            version: 1,
            items: [{ id: ENG_40, kind: "start", to: gap40?.to?.id }],
          })
          yield* until(linear.WatchLinear(), (state) => behindOf(state) === 0)

          // Two starts: two runs work on issues Linear still says are Todo.
          yield* startOn(ENG_41)
          yield* startOn(ENG_18)
          const two = yield* until(linear.WatchBehind(), (items) => items.length === 2)
          assert.deepStrictEqual(keysOf(two), ["ENG-18", "ENG-41"])
          assert.isTrue(two.every((one) => one.gap?.kind === "start" && one.gap.certain))
          yield* until(linear.WatchLinear(), (state) => behindOf(state) === 2)
          const listed = yield* until(
            linear.WatchIssues({ view: "all", filter: "" }),
            (page) => page.items.filter((one) => one.gap !== null).length === 2,
          )
          assert.strictEqual(listed.items.find((one) => one.issue.id === ENG_40)?.gap, null)

          // `Shift+U`, `Mod+Enter`: the checked ones (both certain) leave through the one door.
          const state = yield* until(linear.WatchLinear(), (it) => it._tag === "Ready")
          const me = state._tag === "Ready" ? (state.me?.id ?? null) : null
          const changes = two.flatMap((one) => {
            const change = one.gap === null ? null : gapChangeOf(one.issue, one.gap, me)
            return change === null ? [] : [change]
          })
          // The streams are open before the update: they fall to zero by themselves.
          const counted = yield* Effect.forkChild(
            until(linear.WatchLinear(), (it) => behindOf(it) === 0),
          )
          const cleared = yield* Effect.forkChild(
            until(linear.WatchBehind(), (items) => items.length === 0),
          )
          const results = yield* linear.ApplyIssueChanges({ changes })
          assert.deepStrictEqual(
            results.map((one) => one.outcome),
            ["done", "done"],
          )
          yield* Fiber.join(counted)
          yield* Fiber.join(cleared)
        }).pipe(Effect.provide(SandboxTestApp({ project: PROJECT, home, seed: "ready" })))
      }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
    120_000,
  )
})
