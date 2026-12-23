import { existsSync, readdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { type ActionDef, literal } from "@daive/sdk/contracts"
import type { ActionKind } from "@daive/sdk/server"
import { assert, describe, it } from "@effect/vitest"
import { Deferred, Effect, Stream } from "effect"
import { Catalog } from "../../../src/server/catalog/index.ts"
import { Launcher, RunStore } from "../../../src/server/runs/index.ts"
import { HeldSessions } from "../../../src/server/sessions/index.ts"
import {
  launch,
  planFor,
  requestFor,
  runEnded,
  runsApp,
  runWhen,
  seen,
  withHome,
  workspaceAt,
} from "./runsKit.ts"

const ME = { _tag: "Me" } as const
const API = [{ kind: "workspace", id: "api" }] as const

const defOf = (name: string, patch: Partial<ActionDef> = {}): ActionDef => ({
  name,
  label: literal(name),
  description: literal(name),
  inputs: [],
  outputs: [],
  bindings: [],
  placement: { _tag: "NoWorkspace" },
  effects: "read",
  issues: [],
  ...patch,
})

/** The kind `acme`, whose runs can work in no workspace unless `can` is off. */
const register = (definitions: ReadonlyArray<ActionDef>, start: ActionKind["start"], can = true) =>
  Effect.gen(function* () {
    yield* (yield* Catalog).registerActionKind("acme", {
      kind: "acme",
      label: literal("Acme"),
      definitions: Stream.concat(Stream.make(definitions), Stream.never),
      ...(can ? { withoutWorkspace: true as const } : {}),
      start,
    })
  })

const STEP = { targets: [], inputs: {}, place: "own" } as const
const LONE = { kind: "acme", name: "lone" } as const

describe("a run that works in no workspace", () => {
  it.live("runs in an empty folder of its own, which holds no other run and goes with it", () =>
    withHome((home, folder) => {
      const kept = seen()
      const workspaces = [workspaceAt("api", folder)]
      return Effect.gen(function* () {
        const started = yield* Deferred.make<{ cwd: string; held: ReadonlyArray<string> }>()
        yield* register([defOf("lone"), defOf("other")], (scope) =>
          scope.run.subject.name === "other"
            ? Effect.never
            : Effect.gen(function* () {
                yield* Deferred.succeed(started, {
                  cwd: scope.cwd,
                  held: readdirSync(scope.cwd),
                })
                writeFileSync(join(scope.cwd, "left.txt"), "a file of the run")
              }),
        )
        const launcher = yield* Launcher
        // One under way in no workspace holds no folder: the next one starts beside it.
        const other = yield* launch(
          launcher.launch(yield* requestFor({ kind: "acme", name: "other" }, [], []), ME),
        )
        assert.strictEqual(other.outcome, "started")
        const run = yield* launcher.launch(yield* requestFor(LONE, [], workspaces), ME)
        const { cwd, held } = yield* Deferred.await(started).pipe(Effect.timeout("10 seconds"))
        assert.strictEqual(cwd, join(home, "runs", run.id))
        assert.deepStrictEqual(held, [])

        const ended = yield* runEnded(run.id)
        assert.strictEqual(ended.status, "succeeded")
        assert.deepStrictEqual(ended.placement, { workspace: null, checkout: null, path: cwd })
        assert.deepStrictEqual(ended.targets, {})
        assert.deepStrictEqual(kept.placed, [])
        // Its folder stays to be read, as long as its run is kept.
        assert.isTrue(existsSync(join(cwd, "left.txt")))
        yield* (yield* RunStore).remove([run.id])
        assert.isFalse(existsSync(cwd))
      }).pipe(Effect.provide(runsApp(home, workspaces, "at once", kept)), Effect.scoped)
    }),
  )

  it.live("opens its sessions in its own folder, on no workspace", () =>
    withHome((home, folder) => {
      const workspaces = [workspaceAt("api", folder)]
      return Effect.gen(function* () {
        yield* register([defOf("lone")], (scope) =>
          Effect.asVoid(Effect.orDie(scope.openSession({ quiet: true }))),
        )
        const run = yield* (yield* Launcher).launch(yield* requestFor(LONE, [], workspaces), ME)
        const opened = yield* runWhen(run.id, (it) => it.sessions.length > 0)
        const session = yield* (yield* HeldSessions).get(opened.sessions[0] ?? "")
        assert.strictEqual(session.cwd, join(home, "runs", run.id))
        assert.isNull(session.workspace ?? null)
      }).pipe(Effect.provide(runsApp(home, workspaces)), Effect.scoped)
    }),
  )

  it.live("launches a step without giving it a workspace, nor asking one of a step like it", () =>
    withHome((home, folder) => {
      const workspaces = [workspaceAt("api", folder)]
      return Effect.gen(function* () {
        const steps = yield* Deferred.make<ReadonlyArray<string>>()
        yield* register(
          [defOf("parent"), defOf("lone"), defOf("here", { placement: { _tag: "Here" } })],
          (scope) =>
            scope.run.subject.name !== "parent"
              ? Effect.void
              : Effect.gen(function* () {
                  const child = yield* scope.children.launch({
                    step: "one",
                    subject: LONE,
                    ...STEP,
                  })
                  // One that needs a workspace has none to take from its parent: it is refused, with why.
                  const refused = yield* Effect.flip(
                    scope.children.launch({
                      step: "two",
                      subject: { kind: "acme", name: "here" },
                      ...STEP,
                    }),
                  )
                  yield* Deferred.succeed(steps, [child.id, String(refused._tag)])
                }).pipe(Effect.orDie),
        )
        const request = yield* requestFor({ kind: "acme", name: "parent" }, [], workspaces)
        const run = yield* (yield* Launcher).launch(request, ME)
        const [child, refused] = yield* Deferred.await(steps).pipe(Effect.timeout("10 seconds"))
        const ended = yield* runEnded(child ?? "")
        assert.strictEqual(ended.status, "succeeded")
        assert.isNull(ended.placement.workspace)
        assert.strictEqual(ended.placement.path, join(home, "runs", child ?? ""))
        assert.strictEqual(refused, "LaunchRefused")
        assert.strictEqual((yield* runEnded(run.id)).status, "succeeded")
      }).pipe(Effect.provide(runsApp(home, workspaces)), Effect.scoped)
    }),
  )

  it.live("is launched by a rule whose event is on nothing", () =>
    withHome((home, folder) =>
      Effect.gen(function* () {
        yield* register([defOf("lone")], () => Effect.void)
        const run = yield* (yield* Launcher).launchByRule(
          {
            id: "r-1",
            name: "Every morning",
            enabled: true,
            on: [],
            where: {},
            subject: LONE,
            inputs: {},
            owner: "core",
            since: 0,
            createdAt: 0,
            updatedAt: 0,
            allowed: { at: 0, saw: null },
          },
          { event: "ev-1", depth: 1, target: null, notTwice: true },
        )
        const ended = yield* runEnded(run.id)
        assert.strictEqual(ended.status, "succeeded")
        assert.isNull(ended.placement.workspace)
      }).pipe(Effect.provide(runsApp(home, [workspaceAt("api", folder)])), Effect.scoped),
    ),
  )

  it.live("is refused, with why, on a workspace and for a kind that cannot", () =>
    withHome((home, folder) => {
      const workspaces = [workspaceAt("api", folder)]
      return Effect.gen(function* () {
        yield* register([defOf("lone")], () => Effect.void)
        const onApi = yield* planFor(LONE, API, workspaces)
        assert.deepStrictEqual(
          onApi.needs.map((need) => need._tag),
          ["NotOffered"],
        )
        // Not only the dialog: the server judges the request it is sent.
        const request = yield* requestFor(LONE, [], workspaces)
        const refused = yield* Effect.flip(
          (yield* Launcher).launch({ ...request, targets: { target: [...API] } }, ME),
        )
        assert.deepStrictEqual(
          refused.needs.map((need) => need._tag),
          ["NotOffered"],
        )
      }).pipe(Effect.provide(runsApp(home, workspaces)), Effect.scoped)
    }).pipe(
      Effect.andThen(
        withHome((home, folder) => {
          const workspaces = [workspaceAt("api", folder)]
          return Effect.gen(function* () {
            yield* register([defOf("lone")], () => Effect.void, false)
            const planned = yield* planFor(LONE, [], workspaces)
            assert.deepStrictEqual(
              planned.needs.map((need) => need._tag),
              ["Issues"],
            )
          }).pipe(Effect.provide(runsApp(home, workspaces)), Effect.scoped)
        }),
      ),
    ),
  )
})
