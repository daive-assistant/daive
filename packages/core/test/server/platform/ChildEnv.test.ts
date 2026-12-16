import { existsSync, mkdirSync, mkdtempSync, readlinkSync, rmSync, symlinkSync } from "node:fs"
import { homedir, tmpdir } from "node:os"
import { join } from "node:path"
import { ChildEnv } from "@daive/sdk/server"
import { assert, describe, it } from "@effect/vitest"
import { Effect } from "effect"
import {
  ChildEnvIsolated,
  isolatedUserHome,
  useIsolatedUserHome,
} from "../../../src/server/platform/index.ts"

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

  it.effect("links the running node again when a kept home links one that is gone", () =>
    Effect.gen(function* () {
      const home = mkdtempSync(join(tmpdir(), "daive-childenv-"))
      yield* Effect.addFinalizer(() => Effect.sync(() => rmSync(home, { recursive: true })))
      mkdirSync(join(home, "bin"))
      symlinkSync(join(home, "upgraded-away", "node"), join(home, "bin", "node"))
      yield* ChildEnv.pipe(Effect.provide(ChildEnvIsolated(home)))
      assert.strictEqual(readlinkSync(join(home, "bin", "node")), process.execPath)
    }).pipe(Effect.scoped),
  )

  it.effect("makes the sandbox's user home this process's own, for what reads ~", () =>
    Effect.gen(function* () {
      const home = mkdtempSync(join(tmpdir(), "daive-childenv-"))
      const before = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE }
      yield* Effect.addFinalizer(() =>
        Effect.sync(() => {
          for (const [name, value] of Object.entries(before)) {
            if (value === undefined) delete process.env[name]
            else process.env[name] = value
          }
          rmSync(home, { recursive: true })
        }),
      )
      const made = useIsolatedUserHome(home)
      assert.strictEqual(made, isolatedUserHome(home))
      assert.isTrue(existsSync(made))
      assert.strictEqual(homedir(), made)
    }).pipe(Effect.scoped),
  )
})
