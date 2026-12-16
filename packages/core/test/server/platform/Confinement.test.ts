import { symlinkSync } from "node:fs"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import { Effect, FileSystem, Layer } from "effect"
import { AppInfo, Confinement } from "../../../src/server/platform/index.ts"

/** `Confinement.layer` for an app of `mode` whose home is `home`. */
const confinementOf = (mode: "sandbox" | "test" | "production", home: string) =>
  Effect.provide(
    Confinement,
    Confinement.layer.pipe(
      Layer.provide(
        Layer.succeed(
          AppInfo,
          AppInfo.of({
            mode,
            version: "0.0.0",
            project: { name: "p", root: home },
            home,
            port: null,
            startedAt: 0,
          }),
        ),
      ),
    ),
  )

describe("Confinement", () => {
  it.live("keeps a sandbox inside its home, links and `..` followed as the system does", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const root = yield* fs.realPath(yield* fs.makeTempDirectoryScoped({ prefix: "daive-bound-" }))
      const home = `${root}/home`
      const outside = `${root}/outside`
      yield* fs.makeDirectory(`${home}/user-home/code`, { recursive: true })
      yield* fs.makeDirectory(`${outside}/deep`, { recursive: true })
      // A link inside the home that leads out of it, and one whose `..` climbs out from elsewhere.
      symlinkSync(outside, `${home}/user-home/out`)
      symlinkSync(`${outside}/deep`, `${home}/user-home/deep`)

      const bound = yield* confinementOf("sandbox", home)
      assert.strictEqual(bound.root, home)
      assert.isTrue(yield* bound.allows(home))
      assert.isTrue(yield* bound.allows(`${home}/user-home/code`))
      assert.isTrue(yield* bound.allows(`${home}/user-home/not-yet/made`))
      assert.isFalse(yield* bound.allows(root))
      assert.isFalse(yield* bound.allows("/"))
      assert.isFalse(yield* bound.allows(`${home}/..`))
      assert.isFalse(yield* bound.allows(`${home}/user-home/out`))
      assert.isFalse(yield* bound.allows(`${home}/user-home/out/new`))
      // Lexically `<home>/user-home`; for the system, `<outside>`.
      assert.isFalse(yield* bound.allows(`${home}/user-home/deep/..`))
      assert.isFalse(yield* bound.allows("relative/path"))
      const refused = yield* Effect.flip(bound.check(outside))
      assert.deepStrictEqual<unknown>(refused.message, {
        key: "core.platform.outsideSandbox",
        params: { path: outside },
      })

      for (const mode of ["test", "production"] as const) {
        const none = yield* confinementOf(mode, home)
        assert.isNull(none.root)
        assert.isTrue(yield* none.allows("/"))
      }
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )
})
