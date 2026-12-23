import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { coreClient, pluginClient, SandboxTestApp, until } from "@daive/sandbox/testing"
import {
  type CatalogSnapshot,
  type Choices,
  type LaunchPlan,
  plan,
  type ReadState,
  type Run,
  readKeyOf,
  subjectKey,
  type TargetLookup,
  type Workspace,
} from "@daive/sdk/contracts"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import { Effect, FileSystem } from "effect"
import { ISSUE_KIND, type IssueDetail, LinearPlugin } from "../src/shared/index.ts"

/** The project of the example, whose sandbox these tests run (on a home of their own). */
const PROJECT = fileURLToPath(new URL("../../../examples/linear", import.meta.url))

/** `Start` on an issue: the core's isolated session. */
const START = "session:isolated"

/** `ENG-41`, which `ENG-40` blocks. */
const ENG_41 = { kind: ISSUE_KIND, id: "issue-eng-41" }

/** The branch `ENG-40` is worked on in the seed's folder `app`: a worktree named by its key. */
const ENG_40_BRANCH = "eng-40-reject-empty-files"

/** Plans `Start` on `ENG-41` as the launch dialog does: its reads made, then `choices`. */
const planStart = (choices: Choices) =>
  Effect.gen(function* () {
    const core = yield* coreClient
    const snapshot = yield* until(core.WatchCatalog(), (it: CatalogSnapshot) =>
      it.launchables.some((one) => subjectKey(one.subject) === START),
    )
    const launchable = snapshot.launchables.find((one) => subjectKey(one.subject) === START)
    if (launchable === undefined) return yield* Effect.die("Start is not launchable")
    const found = yield* core.ListTargets({ refs: [ENG_41] })
    const targets = found.flatMap((one: TargetLookup) =>
      one._tag === "Found" ? [one.snapshot] : [],
    )
    const workspaces = yield* until(core.WatchWorkspaces(), (all) => all.length >= 2)
    let reads: Record<string, ReadState> = {}
    let planned: LaunchPlan = plan({
      launchable,
      targets,
      kinds: snapshot.targetKinds,
      workspaces,
      reads,
      choices,
    })
    while (planned.reads.length > 0) {
      const results = yield* core.ListLaunchReads({ reads: planned.reads })
      reads = {
        ...reads,
        ...Object.fromEntries(results.map((one) => [one.key, one.state])),
        // A read nobody answered stays failed, so that planning ends.
        ...Object.fromEntries(
          planned.reads
            .filter((one) => !results.some((result) => result.key === readKeyOf(one)))
            .map((one) => [readKeyOf(one), { _tag: "Failed", reason: { literal: "" } } as const]),
        ),
      }
      planned = plan({
        launchable,
        targets,
        kinds: snapshot.targetKinds,
        workspaces,
        reads,
        choices,
      })
    }
    return { planned, workspaces, targets }
  })

/** The page of `ENG-41` once `holds`. */
const pageWhen = (holds: (detail: IssueDetail) => boolean) =>
  Effect.gen(function* () {
    const linear = yield* pluginClient(LinearPlugin)
    return yield* until(linear.WatchIssue({ key: "ENG-41" }), holds)
  })

describe("Start on an issue", () => {
  it.live(
    "starts from its blocker's branch, in the folder its rule names, and says Linear is behind",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const home = yield* fs.realPath(
          yield* fs.makeTempDirectoryScoped({ prefix: "daive-linear-start-" }),
        )
        yield* Effect.gen(function* () {
          const core = yield* coreClient
          const linear = yield* pluginClient(LinearPlugin)
          yield* until(linear.WatchIssues({ view: "all", filter: "" }), (page) => page.total === 60)

          // The branch of `ENG-40` is a worktree of the folder `app`: `ENG-41` starts from it.
          const base = yield* core.ListLaunchReads({
            reads: [{ _tag: "Field", target: ENG_41, field: "base_branch" }],
          })
          assert.deepStrictEqual(base[0]?.state, { _tag: "Done", value: ENG_40_BRANCH })
          const page = yield* pageWhen((detail) => detail.startsFrom?.branch === ENG_40_BRANCH)
          assert.deepStrictEqual(page.startsFrom, {
            blocker: "ENG-40",
            state: "Todo",
            branch: ENG_40_BRANCH,
          })
          // Two folders and no rule: the dialog asks which.
          assert.strictEqual(page.folder._tag, "Pick")
          assert.isNull(page.folderRule)
          assert.isNull(page.lastRunAt)
          // Still Todo in Linear: a start would move it to In Progress, mine already.
          assert.strictEqual(page.start?.to.name, "In Progress")
          assert.isFalse(page.start?.assignMe)

          const asked = yield* planStart({ inputs: {}, workspace: null })
          assert.isNull(asked.planned.request)
          assert.isTrue(asked.planned.needs.some((need) => need._tag === "Workspace"))
          const app = asked.workspaces.find((one: Workspace) => one.name === "app")
          assert.isDefined(app)
          const snapshot = asked.targets[0]
          assert.strictEqual(snapshot?.branch, "ada/eng-41-import-a-folder")

          // Only this time: the folder chosen in the dialog.
          const once = yield* planStart({ inputs: {}, workspace: app?.id ?? null })
          const request = once.planned.request
          if (request === null) return yield* Effect.die(JSON.stringify(once.planned.needs))
          const checkout = once.planned.placement?.checkout
          assert.deepStrictEqual(checkout, {
            _tag: "Isolated",
            name: "eng-41",
            branch: "ada/eng-41-import-a-folder",
            base: ENG_40_BRANCH,
          })
          const { run } = yield* core.Launch({ request })
          const placed = yield* until(
            core.WatchRun({ id: run.id }),
            (it: Run) => it.placement.checkout?._tag === "Isolated",
          )
          assert.strictEqual(
            placed.placement.checkout?._tag === "Isolated" ? placed.placement.checkout?.base : null,
            ENG_40_BRANCH,
          )
          // The run is seen on the page: what the toast waits for.
          yield* pageWhen((detail) => detail.lastRunAt !== null)

          // Always for team ENG: a rule, a file of the project's `linear/folders/`.
          yield* linear.SaveFolderRule({ filter: "team:ENG", repository: "acme/app" })
          const file = join(home, "authored", "linear", "folders", "team-eng.json")
          assert.isTrue(existsSync(file))
          assert.deepStrictEqual(JSON.parse(readFileSync(file, "utf8")), {
            version: 1,
            filter: "team:ENG",
            repository: "acme/app",
          })
          const ruled = yield* pageWhen((detail) => detail.folder._tag === "Found")
          assert.deepStrictEqual(ruled.folder, { _tag: "Found", workspace: app?.id ?? "" })
          assert.strictEqual(ruled.folderRule, "team:ENG")
          // The next start asks no folder.
          const spared = yield* planStart({ inputs: {}, workspace: null })
          assert.isFalse(spared.planned.needs.some((need) => need._tag === "Workspace"))
          assert.strictEqual(spared.planned.placement?.workspace, app?.id)

          // A rule whose repository is not open here: nowhere, with why.
          yield* linear.SaveFolderRule({ filter: 'project:"Exports"', repository: "acme/api" })
          const elsewhere = yield* until(
            linear.WatchIssue({ key: "ENG-31" }),
            (detail) => detail.folder._tag === "Nowhere",
          )
          assert.strictEqual(elsewhere.folderRule, 'project:"Exports"')
        }).pipe(Effect.provide(SandboxTestApp({ project: PROJECT, home, seed: "ready" })))
      }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
    120_000,
  )
})
