import { mkdirSync, rmSync } from "node:fs"
import { join } from "node:path"
import {
  type ActionDef,
  CatalogRpcs,
  type LaunchedBy,
  type LaunchRequest,
  launchableIn,
  literal,
  NO_CHOICES,
  type PlanInput,
  plan,
  type Reuse,
  type Subject,
  type Workspace,
} from "@daive/sdk/contracts"
import type { ActionKind, RunScope, TargetKind } from "@daive/sdk/server"
import { assert, describe, it } from "@effect/vitest"
import { Effect, Option, Stream } from "effect"
import { RpcTest } from "effect/rpc"
import { Catalog } from "../../../src/server/catalog/index.ts"
import { Launcher } from "../../../src/server/runs/index.ts"
import { first, keyOf } from "../../helpers.ts"
import { onDisk, runEnded, runsApp, runWhen, withHome, workspaceAt } from "./runsKit.ts"

const ME = { _tag: "Me" } as const

/** An issue of a tracker, in the workspace its id begins with (`api-7`, `web-2`). */
const issueKind: TargetKind<{ readonly id: string }> = {
  kind: "issue",
  label: literal("Issue"),
  plural: literal("Issues"),
  trust: "own",
  fields: {},
  identify: ({ id }) => ({ id, label: `#${id}`, title: id, url: null, href: null, name: id }),
  values: () => ({}),
  resolve: (id) => Effect.succeed({ id }),
  workspaceFor: ({ id }) => ({ _tag: "Found", workspace: id.split("-")[0] ?? "api" }),
}

const API_ISSUE = { kind: "acme.issue", id: "api-7" } as const
const WEB_ISSUE = { kind: "acme.issue", id: "web-2" } as const

const onIssue = (name: string, patch: Partial<ActionDef> = {}): ActionDef => ({
  name,
  label: literal(name),
  description: literal(name),
  inputs: [],
  outputs: [],
  bindings: [{ kind: "acme.issue" }],
  effects: "read",
  issues: [],
  ...patch,
})

/** In a worktree of its own, named by its input `name`. */
const isolated = (name: string) =>
  onIssue(name, {
    inputs: [{ name: "name", type: "string", label: literal("Name") }],
    placement: { _tag: "Isolated", name: "name" },
  })

const DONE: Subject = { kind: "acme", name: "done" }
const COPY: Subject = { kind: "acme", name: "copy" }
const WAIT: Subject = { kind: "acme", name: "wait" }
const TRIAL: Subject = { kind: "acme", name: "trial" }

const DEFINITIONS = [onIssue("done"), isolated("copy"), onIssue("wait"), isolated("trial")]

/** What the trial's body saw: the reuse of its run, and its folder. */
interface Saw {
  readonly reuse: Reuse | null
  readonly cwd: string
}

/** The kind `acme`: `wait` and `trial` wait until a reattach lets them go; the others end. */
const acmeKind = (saw: Array<Saw>, more: Partial<ActionKind> = {}): ActionKind => ({
  kind: "acme",
  label: literal("Acme"),
  definitions: Stream.concat(Stream.make(DEFINITIONS), Stream.never),
  start: (scope: RunScope) =>
    Effect.gen(function* () {
      const name = scope.run.subject.name
      if (name === "trial") saw.push({ reuse: scope.run.request.reuse ?? null, cwd: scope.cwd })
      if (name === "trial" || name === "wait") {
        yield* scope.wait({ id: "later", reason: literal("Later"), forMe: false })
        yield* Effect.never
      }
    }),
  ...more,
})

const registerAcme = (kind: ActionKind) =>
  Effect.gen(function* () {
    const catalog = yield* Catalog
    yield* catalog.registerTargetKind("acme", issueKind)
    yield* catalog.registerActionKind("acme", kind)
    yield* first(catalog.snapshot, (one) =>
      one.launchables.some((it) => it.subject.name === "trial"),
    )
  })

/**
 * The request the launch dialog would send for `subject` on `target`, planned in the folder of the
 * run it adopts when `adopted` says one, with `reuse`.
 */
const requestOf = (
  subject: Subject,
  target: { readonly kind: string; readonly id: string },
  workspaces: ReadonlyArray<Workspace>,
  inputs: LaunchRequest["inputs"],
  reuse: Reuse | null,
  adopted?: PlanInput["adopted"],
) =>
  Effect.gen(function* () {
    const catalog = yield* RpcTest.makeClient(CatalogRpcs)
    const snapshot = Option.getOrThrow(yield* Stream.runHead(catalog.WatchCatalog()))
    const launchable = launchableIn(snapshot, subject)
    if (launchable === null) throw new Error("unknown subject")
    const found = yield* catalog.ListTargets({ refs: [target] })
    const planned = plan({
      launchable,
      targets: found.flatMap((it) => (it._tag === "Found" ? [it.snapshot] : [])),
      kinds: snapshot.targetKinds,
      workspaces,
      reads: {},
      choices: { ...NO_CHOICES, inputs },
      ...(adopted === undefined ? {} : { adopted }),
    })
    if (planned.request === null) throw new Error(JSON.stringify(planned.needs))
    return reuse === null ? planned.request : { ...planned.request, reuse }
  })

const reuseOf = (run: string | null, adopt: Record<string, string> = {}): Reuse => ({
  run,
  adopt,
  until: "fix",
  items: 1,
})

/** Two git workspaces, `api` and `web`, with their folders. */
const workspacesIn = (home: string, folder: string) => {
  const web = join(home, "web")
  mkdirSync(web, { recursive: true })
  return [workspaceAt("api", folder), workspaceAt("web", web)]
}

describe("a launch that starts again from kept steps (`reuse`)", () => {
  it.live("reaches the body when I launch it, and again after a restart", () =>
    withHome((home, folder) => {
      const workspaces = workspacesIn(home, folder)
      const saw: Array<Saw> = []
      return Effect.gen(function* () {
        const reuse = yield* Effect.gen(function* () {
          yield* registerAcme(acmeKind(saw))
          const launcher = yield* Launcher
          const done = yield* launcher.launch(
            yield* requestOf(DONE, API_ISSUE, workspaces, {}, null),
            ME,
          )
          assert.strictEqual((yield* runEnded(done.id)).status, "succeeded")
          const reuse = reuseOf(done.id)
          const trial = yield* launcher.launch(
            yield* requestOf(TRIAL, API_ISSUE, workspaces, { name: "try-1" }, reuse),
            ME,
          )
          yield* runWhen(trial.id, (it) => it.status === "waiting")
          assert.deepStrictEqual(
            saw.map((one) => one.reuse),
            [reuse],
          )
          // Kept with the run: what a restart reads again.
          const kept = yield* onDisk(home, trial.id, (it) => it.status === "waiting")
          assert.deepStrictEqual(kept.request.reuse, reuse)
          return { reuse, trial: trial.id }
        }).pipe(Effect.provide(runsApp(home, workspaces)), Effect.scoped)

        yield* Effect.gen(function* () {
          const again: Array<Reuse | null> = []
          yield* registerAcme(
            acmeKind(saw, {
              reattach: (scope) =>
                Effect.gen(function* () {
                  again.push(scope.run.request.reuse ?? null)
                  yield* scope.unwait("later")
                }),
            }),
          )
          assert.strictEqual((yield* runEnded(reuse.trial)).status, "succeeded")
          assert.deepStrictEqual(again, [reuse.reuse])
        }).pipe(Effect.provide(runsApp(home, workspaces)), Effect.scoped)
      })
    }),
  )

  it.live("is refused from a step, a plugin's trigger or a rule", () =>
    withHome((home, folder) => {
      const workspaces = workspacesIn(home, folder)
      return Effect.gen(function* () {
        yield* registerAcme(acmeKind([]))
        const launcher = yield* Launcher
        const done = yield* launcher.launch(
          yield* requestOf(DONE, API_ISSUE, workspaces, {}, null),
          ME,
        )
        yield* runEnded(done.id)
        const request = yield* requestOf(DONE, API_ISSUE, workspaces, {}, reuseOf(done.id))
        const others: ReadonlyArray<LaunchedBy> = [
          { _tag: "Run", run: done.id, step: "again" },
          { _tag: "Trigger", trigger: "acme/nightly" },
          { _tag: "Rule", rule: "acme/r", event: "ev-1", depth: 1, released: true },
        ]
        const refused = yield* Effect.forEach(others, (by) =>
          Effect.flip(launcher.launch(request, by)),
        )
        assert.deepStrictEqual(
          refused.map((one) => keyOf(one.message)),
          others.map(() => "core.launch.reuseNotMine"),
        )
        // Mine, the same request starts.
        const mine = yield* launcher.launch(request, ME)
        assert.strictEqual((yield* runEnded(mine.id)).status, "succeeded")
      }).pipe(Effect.provide(runsApp(home, workspaces)), Effect.scoped)
    }),
  )

  it.live(
    "is refused with `reuseGone` for a run not kept, not ended, elsewhere or without folder",
    () =>
      withHome((home, folder) => {
        const workspaces = workspacesIn(home, folder)
        return Effect.gen(function* () {
          yield* registerAcme(acmeKind([]))
          const launcher = yield* Launcher
          const launched = (
            subject: Subject,
            target: typeof API_ISSUE | typeof WEB_ISSUE,
            inputs = {},
          ) =>
            Effect.flatMap(requestOf(subject, target, workspaces, inputs, null), (request) =>
              launcher.launch(request, ME),
            )
          const waiting = yield* launched(WAIT, API_ISSUE)
          yield* runWhen(waiting.id, (it) => it.status === "waiting")
          const elsewhere = yield* launched(DONE, WEB_ISSUE)
          yield* runEnded(elsewhere.id)
          const copy = yield* launched(COPY, API_ISSUE, { name: "gone-copy" })
          const removed = yield* runEnded(copy.id)
          rmSync(removed.placement.path, { recursive: true, force: true })
          const done = yield* launched(DONE, API_ISSUE)
          yield* runEnded(done.id)

          const reuses = [
            reuseOf("run-unknown"),
            reuseOf(waiting.id),
            reuseOf(elsewhere.id),
            reuseOf(null, { fix: copy.id }),
            // One gone among the kept ones is enough.
            reuseOf(done.id, { fix: "run-unknown" }),
          ]
          const refused = yield* Effect.forEach(reuses, (reuse) =>
            Effect.flatMap(requestOf(DONE, API_ISSUE, workspaces, {}, reuse), (request) =>
              Effect.flip(launcher.launch(request, ME)),
            ),
          )
          assert.deepStrictEqual(
            refused.map((one) => [keyOf(one.message), one.needs.length]),
            reuses.map(() => ["core.launch.reuseGone", 0]),
          )
        }).pipe(Effect.provide(runsApp(home, workspaces)), Effect.scoped)
      }),
  )

  it.live("places a trial that adopts a run in that run's folder", () =>
    withHome((home, folder) => {
      const workspaces = workspacesIn(home, folder)
      const saw: Array<Saw> = []
      return Effect.gen(function* () {
        yield* registerAcme(acmeKind(saw))
        const launcher = yield* Launcher
        const copy = yield* launcher.launch(
          yield* requestOf(COPY, API_ISSUE, workspaces, { name: "kept-copy" }, null),
          ME,
        )
        const kept = yield* runEnded(copy.id)
        assert.strictEqual(kept.placement.checkout?._tag, "Isolated")
        const branch =
          kept.placement.checkout?._tag === "Isolated" ? kept.placement.checkout?.branch : ""
        const adopted = {
          workspace: "api",
          checkout: { _tag: "Existing", branch, path: kept.placement.path },
        } as const
        const reuse = reuseOf(null, { fix: copy.id })
        // Planned as the dialog plans it, the trial would have made a new copy: `seen` differs.
        const unadopted = yield* requestOf(TRIAL, API_ISSUE, workspaces, { name: "new" }, reuse)
        const changed = yield* Effect.flip(launcher.launch(unadopted, ME))
        assert.strictEqual(keyOf(changed.message), "core.launch.changed")

        const trial = yield* launcher.launch(
          yield* requestOf(TRIAL, API_ISSUE, workspaces, { name: "new" }, reuse, adopted),
          ME,
        )
        assert.deepStrictEqual(trial.placement, { ...adopted, path: kept.placement.path })
        yield* runWhen(trial.id, (it) => it.status === "waiting")
        assert.deepStrictEqual(
          saw.map((one) => one.cwd),
          [kept.placement.path],
        )
      }).pipe(Effect.provide(runsApp(home, workspaces)), Effect.scoped)
    }),
  )
})
