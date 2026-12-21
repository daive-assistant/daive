import { fileURLToPath } from "node:url"
import {
  coreClient,
  pluginClient,
  SandboxTestApp,
  sandboxClient,
  until,
} from "@daive/sandbox/testing"
import {
  type CatalogSnapshot,
  type LaunchPlan,
  plan,
  type ReadState,
  readKeyOf,
  type Session,
  subjectKey,
  type TargetLookup,
  type Workspace,
} from "@daive/sdk/contracts"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import { Clock, Effect, FileSystem } from "effect"
import { ISSUE_KIND, type IssueItem, type IssuesPage, LinearPlugin } from "../src/shared/index.ts"

/** The project of the example, whose sandbox these tests run (on a home of their own). */
const PROJECT = fileURLToPath(new URL("../../../examples/linear", import.meta.url))

/** `Start` on an issue: the core's isolated session, which plays `works-on-issue` here. */
const START = "session:isolated"

/** `ENG-31`, `Export as CSV`: mine, in progress, what `issue-canceled` moves. */
const ENG_31 = { kind: ISSUE_KIND, id: "issue-eng-31" }

const itemOf = (page: IssuesPage, key: string): IssueItem | undefined =>
  page.items.find((one) => one.issue.key === key)

/** Launches `Start` on `ENG-31` in the folder `app`, as the launch dialog does. */
const startEng31 = Effect.gen(function* () {
  const core = yield* coreClient
  const snapshot = yield* until(core.WatchCatalog(), (it: CatalogSnapshot) =>
    it.launchables.some((one) => subjectKey(one.subject) === START),
  )
  const launchable = snapshot.launchables.find((one) => subjectKey(one.subject) === START)
  if (launchable === undefined) return yield* Effect.die("Start is not launchable")
  const found = yield* core.ListTargets({ refs: [ENG_31] })
  const targets = found.flatMap((one: TargetLookup) => (one._tag === "Found" ? [one.snapshot] : []))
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

describe("the work on an issue", () => {
  it.live(
    "a session that asks puts its issue in Needs me at once, and a change in Linear under it is a drift",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const home = yield* fs.realPath(
          yield* fs.makeTempDirectoryScoped({ prefix: "daive-linear-work-" }),
        )
        yield* Effect.gen(function* () {
          const core = yield* coreClient
          const sandbox = yield* sandboxClient
          const linear = yield* pluginClient(LinearPlugin)
          const all = yield* until(
            linear.WatchIssues({ view: "all", filter: "" }),
            (page) => page.total === 60,
          )
          // Without GitLab, nothing is in review: no linked end is open or ready to merge (a
          // worktree that names an issue by its branch is an end, with no such trait).
          assert.isFalse(all.items.some((one) => one.step === "review"))
          assert.isTrue(
            all.items.every((one) => one.work.ends.every((end) => end.traits.length === 0)),
          )
          // Grouped by what happens here: what Linear says, nothing of Daive yet.
          assert.strictEqual(itemOf(all, "ENG-31")?.step, "started")
          assert.strictEqual(itemOf(all, "ENG-41")?.step, "blocked")
          assert.strictEqual(itemOf(all, "ENG-44")?.step, "refine")
          assert.strictEqual(itemOf(all, "ENG-18")?.step, "ready")
          assert.strictEqual(itemOf(all, "ENG-2")?.step, "done")

          const run = yield* startEng31
          // The session the run opened asks its question: from then, Needs me in under 2 s.
          const asking = yield* until(core.WatchSessions(), (sessions: ReadonlyArray<Session>) =>
            sessions.some((one) => one.run === run.id && one.status === "waiting"),
          )
          const asked = yield* Clock.currentTimeMillis
          const session = asking.find((one) => one.run === run.id)?.id ?? ""
          const needing = yield* until(
            linear.WatchIssues({ view: "all", filter: "" }),
            (page) => itemOf(page, "ENG-31")?.step === "needsMe",
          )
          const seen = yield* Clock.currentTimeMillis
          assert.isBelow(seen - asked, 2_000)
          const item = itemOf(needing, "ENG-31")
          assert.deepStrictEqual(item?.why, { key: "linear.step.why.question" })
          assert.strictEqual(item?.work.activity?.waitingFor, "question")
          assert.deepStrictEqual(
            item?.work.sessions.map((one) => one.id),
            [session],
          )
          const state = yield* until(
            linear.WatchLinear(),
            (it) => it._tag === "Ready" && it.needsMe >= 1,
          )
          assert.strictEqual(state._tag === "Ready" ? state.needsMe : null, 1)

          // Ana cancels it in Linear while the session is on it: one drift, its fields and states.
          yield* sandbox.Happen({ cue: "issue-canceled" })
          const drifted = yield* until(
            linear.WatchIssues({ view: "all", filter: "" }),
            (page) => itemOf(page, "ENG-31")?.drift != null,
          )
          const drift = itemOf(drifted, "ENG-31")?.drift
          assert.deepStrictEqual(drift?.fields, ["state"])
          assert.strictEqual(drift?.from?.name, "In Progress")
          assert.strictEqual(drift?.to?.name, "Canceled")
          assert.deepStrictEqual(drift?.sessions, [session])
          // Canceled now, yet in Needs me: the drift kept until I dismiss it or tell the session.
          assert.strictEqual(itemOf(drifted, "ENG-31")?.step, "needsMe")
          assert.deepStrictEqual(itemOf(drifted, "ENG-31")?.why, { key: "linear.step.why.drift" })
          const counted = yield* until(
            linear.WatchLinear(),
            (it) => it._tag === "Ready" && it.drifted === 1,
          )
          assert.strictEqual(counted._tag, "Ready")
          const page = yield* until(
            linear.WatchIssue({ key: "ENG-31" }),
            (detail) => detail.item.drift !== null,
          )
          assert.deepStrictEqual(page.item.drift?.fields, ["state"])

          // Dismissed (or told): gone.
          yield* linear.DismissDrift({ ids: [ENG_31.id] })
          const dismissed = yield* until(
            linear.WatchIssues({ view: "all", filter: "" }),
            (page) => itemOf(page, "ENG-31")?.drift === null,
          )
          assert.strictEqual(itemOf(dismissed, "ENG-31")?.step, "done")
          yield* until(linear.WatchLinear(), (it) => it._tag === "Ready" && it.drifted === 0)
        }).pipe(Effect.provide(SandboxTestApp({ project: PROJECT, home, seed: "ready" })))
      }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
    120_000,
  )
})
