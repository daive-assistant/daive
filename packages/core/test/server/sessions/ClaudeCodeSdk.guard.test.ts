import { ChildEnv } from "@daive/sdk/server"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import { Cause, Effect, Exit, FileSystem, Layer } from "effect"
import { AppInfo } from "../../../src/server/platform/index.ts"
import { ClaudeCodeSdk } from "../../../src/server/sessions/adapters/ClaudeCodeSdk.ts"

/*
 * The one test that loads the adapter of the real Claude Code (real-entry.rules.ts): its layer is
 * built here to prove that it dies outside production before any process could start. Nothing
 * here opens a conversation. Its pure functions are read in `sdkTranslation.test.ts`.
 */

describe("the real adapter", () => {
  it.effect("stops when it is built outside production, before any process could start", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const home = yield* fs.makeTempDirectoryScoped()
      // An environment that reaches nothing: should the guard ever go, still no person's home.
      const env = { HOME: home }
      const childEnv = Layer.succeed(
        ChildEnv,
        ChildEnv.of({ base: env, forClaudeCode: env, forGit: env, forScript: () => env }),
      )
      for (const mode of ["test", "sandbox"] as const) {
        const info = Layer.succeed(
          AppInfo,
          AppInfo.of({
            mode,
            version: "0",
            project: { name: "probe", root: home },
            home,
            port: null,
            startedAt: 0,
          }),
        )
        const exit = yield* Effect.void.pipe(
          Effect.provide(ClaudeCodeSdk.layer.pipe(Layer.provide([info, childEnv]))),
          Effect.exit,
        )
        assert.isTrue(Exit.isFailure(exit), mode)
        assert.include(
          Exit.isFailure(exit) ? Cause.pretty(exit.cause) : "",
          `this one runs in ${mode} mode`,
        )
      }
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )
})
