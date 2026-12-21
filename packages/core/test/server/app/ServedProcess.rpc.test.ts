import { readFileSync } from "node:fs"
import { join } from "node:path"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import { Effect, Exit, FileSystem, Layer, Scope } from "effect"
import { TestApp } from "../../../src/testing/index.ts"
import { SERVED_INFO } from "../../fixtures/plugins/served/src/server/index.ts"
import { FIXTURE_PLUGINS } from "../../helpers.ts"

/** Whether the process (or the group, negative) `target` is still there. */
const alive = (target: number): boolean => {
  try {
    process.kill(target, 0)
    return true
  } catch (error) {
    return error instanceof Error && "code" in error && error.code === "EPERM"
  }
}

/** Waits until `target` is gone, 5 s at most: whether it went. */
const gone = (target: number) =>
  Effect.gen(function* () {
    for (let i = 0; i < 100 && alive(target); i++) yield* Effect.sleep("50 millis")
    return !alive(target)
  })

describe("a plugin's long process (ServedProcess)", () => {
  it.live(
    "runs with the environment its plugin built, and stops with the plugin, its group with it",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const home = yield* fs.makeTempDirectoryScoped({ prefix: "daive-served-" })
        const before = process.env.DAIVE_SERVER_ONLY
        process.env.DAIVE_SERVER_ONLY = "of-the-server-alone"
        yield* Effect.addFinalizer(() =>
          Effect.sync(() => {
            if (before === undefined) delete process.env.DAIVE_SERVER_ONLY
            else process.env.DAIVE_SERVER_ONLY = before
          }),
        )
        const app = yield* Scope.make()
        yield* Layer.buildWithScope(
          TestApp({ home, plugins: [join(FIXTURE_PLUGINS, "served")] }),
          app,
        )
        const info = JSON.parse(
          readFileSync(join(home, "data", "served", SERVED_INFO), "utf8"),
        ) as { readonly pid: number; readonly folder: string; readonly env: string }
        const child = Number(readFileSync(join(info.folder, "s.sock.child"), "utf8"))
        assert.isTrue(alive(info.pid) && alive(child))

        // What ChildEnv built for it, and nothing of the server's own environment.
        const env = JSON.parse(readFileSync(info.env, "utf8")) as Record<string, string>
        assert.strictEqual(env.DAIVE_PROBE, "yes")
        assert.isUndefined(env.DAIVE_SERVER_ONLY)

        // The plugin's scope closes with the app: its process and its whole group with it.
        yield* Scope.close(app, Exit.void)
        assert.isTrue(yield* gone(-info.pid))
        assert.isFalse(alive(child))
        const lines = JSON.parse(readFileSync(join(home, "data", "served", ".served.json"), "utf8"))
        assert.deepStrictEqual(lines.processes, [])
      }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
    60_000,
  )
})
