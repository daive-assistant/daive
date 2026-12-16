import { existsSync, mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { ChildEnv } from "@daive/sdk/server"
import { assert, describe, it } from "@effect/vitest"
import { Effect } from "effect"
import { ChildEnvIsolated } from "../../../src/server/platform/index.ts"

describe("ChildEnvIsolated", () => {
  it.effect("gives the home's own bin and the system's folders, never the person's", () =>
    Effect.gen(function* () {
      const home = mkdtempSync(join(tmpdir(), "daive-childenv-"))
      yield* Effect.addFinalizer(() => Effect.sync(() => rmSync(home, { recursive: true })))
      const env = yield* ChildEnv.pipe(Effect.provide(ChildEnvIsolated(home)))
      const folders = (env.base.PATH ?? "").split(":")
      assert.deepStrictEqual(folders, [join(home, "bin"), "/usr/bin", "/bin", "/usr/sbin", "/sbin"])
      assert.isTrue(existsSync(join(home, "bin", "node")))
      assert.isFalse(folders.some((folder) => existsSync(join(folder, "claude"))))
      assert.strictEqual(env.forClaudeCode.PATH, env.base.PATH)
      assert.isUndefined(env.forClaudeCode.ANTHROPIC_API_KEY)
    }).pipe(Effect.scoped),
  )
})
