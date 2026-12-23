import { existsSync } from "node:fs"
import { join } from "node:path"
import { assert, describe, it, vi } from "@effect/vitest"
import { Effect, Layer } from "effect"
import { Launcher } from "../../../src/server/runs/index.ts"
import { Cloner, Workspaces, Worktrees } from "../../../src/server/workspaces/index.ts"
import { eventually, keyOf } from "../../helpers.ts"
import { commit, makeRepo, write } from "../workspaces/repos.ts"
import { onDisk, requestFor, runEnded, runsApp, runWhen, withHome } from "./runsKit.ts"

// Real git on real repositories: slower than the default 5 s when the machine is busy.
vi.setConfig({ testTimeout: 60_000 })

/** A `Cloner` that never ends a copy: the server stops while it prepares the worktree. */
const Stuck = Layer.succeed(
  Cloner,
  Cloner.of({
    whyNot: () => Effect.succeed(null),
    clone: () => Effect.never,
    copy: () => Effect.never,
  }),
)

const preparedAt = (path: string) =>
  Effect.map(
    Effect.flatMap(Worktrees, (worktrees) => worktrees.list("api")),
    (rows) => rows.find((row) => row.path === path)?.prepared ?? null,
  )

describe("a run cut while its worktree was prepared", () => {
  it.live("is interrupted, and ends ready when I resume it", () =>
    withHome((home) => {
      const real = { real: null }
      return Effect.gen(function* () {
        const cut = yield* Effect.gen(function* () {
          const { repo } = yield* makeRepo(home, "repos/api")
          yield* commit(repo, { ".gitignore": ".env.local\n" }, "Ignore")
          yield* write(repo, { ".env.local": "API_KEY=mine\n" })
          const workspaces = yield* Workspaces
          yield* workspaces.add({ path: repo })
          const request = yield* requestFor(
            { kind: "session", name: "isolated" },
            [{ kind: "workspace", id: "api" }],
            yield* workspaces.list,
            { name: "AMP-12" },
          )
          const run = yield* (yield* Launcher).launch(request, { _tag: "Me" })
          yield* runWhen(run.id, (it) => it.status === "preparing")
          // Its worktree made, its copies on their way: then the server stops.
          const path = join(repo, ".claude/worktrees/amp-12")
          const started = yield* eventually(preparedAt(path), (it) => it?.state === "preparing")
          assert.strictEqual(started?.state, "preparing")
          return yield* onDisk(home, run.id, (it) => it.status === "preparing")
        }).pipe(Effect.provide(runsApp(home, [], { real: Stuck })), Effect.scoped)
        assert.strictEqual(cut.placement.checkout?._tag, "Isolated")

        yield* Effect.gen(function* () {
          const workspace = yield* (yield* Workspaces).get("api")
          const path = join(workspace.path, ".claude/worktrees/amp-12")
          // Made, its preparation cut: told as interrupted, its run too.
          assert.strictEqual((yield* preparedAt(path))?.state, "interrupted")
          const launcher = yield* Launcher
          const found = yield* runWhen(cut.id, (it) => it.status === "interrupted")
          assert.strictEqual(keyOf(found.error), "core.run.interruptedByRestart")

          // Resumed: placed again on the same checkout, the worktree with its branch is reused.
          yield* launcher.resume(cut.id)
          const done = yield* runEnded(cut.id)
          assert.deepStrictEqual([done.status, done.placement.path], ["succeeded", path])
          assert.strictEqual((yield* preparedAt(path))?.state, "ready")
          assert.isTrue(existsSync(join(path, ".env.local")))
        }).pipe(Effect.provide(runsApp(home, [], real)), Effect.scoped)
      })
    }),
  )
})
