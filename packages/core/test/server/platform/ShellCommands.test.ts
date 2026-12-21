import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import { Deferred, Effect, Fiber, Layer } from "effect"
import {
  beyondBase,
  ChildEnvIsolated,
  isolatedUserHome,
  printedText,
  ShellCommands,
} from "../../../src/server/platform/index.ts"

/** `ShellCommands` on an isolated environment of a temporary home, and that home. */
const withShell = <A, E>(test: (home: string) => Effect.Effect<A, E, ShellCommands>) =>
  Effect.gen(function* () {
    const home = mkdtempSync(join(tmpdir(), "daive-shell-"))
    yield* Effect.addFinalizer(() => Effect.sync(() => rmSync(home, { recursive: true })))
    return yield* test(home).pipe(
      Effect.provide(
        ShellCommands.layer.pipe(
          Layer.provide(Layer.merge(ChildEnvIsolated(home), NodeServices.layer)),
        ),
      ),
    )
  }).pipe(Effect.scoped)

describe("ShellCommands", () => {
  it.live(
    "adds to the script's environment what the base does not name, never its PATH nor HOME",
    () =>
      withShell((home) =>
        Effect.gen(function* () {
          const shell = yield* ShellCommands
          const ran = yield* shell.run({
            cwd: home,
            command: 'printf "%s|%s|%s" "$PATH" "$HOME" "$EXTRA"',
            limit: "10 seconds",
            env: { PATH: "./node_modules/.bin:/evil", HOME: "/elsewhere", EXTRA: "kept" },
          })
          assert.deepStrictEqual(ran.end, { _tag: "Exited", code: 0 })
          const [path = "", userHome, extra] = printedText(ran.outputs.stdout).split("|")
          assert.isFalse(path.split(":").some((folder) => !folder.startsWith("/")))
          assert.notInclude(path, "/evil")
          assert.strictEqual(userHome, isolatedUserHome(home))
          assert.strictEqual(extra, "kept")
        }),
      ),
  )

  it.live("stops a command past its limit, and on its stop", () =>
    withShell((home) =>
      Effect.gen(function* () {
        const shell = yield* ShellCommands
        const slow = yield* shell.run({ cwd: home, command: "sleep 30", limit: "300 millis" })
        assert.strictEqual(slow.end._tag, "TimedOut")
        const stop = yield* Deferred.make<void>()
        const fiber = yield* Effect.forkChild(
          shell.run({ cwd: home, command: "sleep 30", limit: "1 minute", stop }),
        )
        yield* Effect.sleep("200 millis")
        yield* Deferred.succeed(stop, undefined)
        const stopped = yield* Fiber.join(fiber)
        assert.deepStrictEqual(stopped.end, { _tag: "Stopped" })
      }),
    ),
  )
})

describe("beyondBase", () => {
  it("drops every name the base allow-list covers", () => {
    assert.deepStrictEqual(
      beyondBase({
        PATH: "./bin",
        HOME: "/x",
        LC_ALL: "C",
        CI: "1",
        NODE_ENV: "test",
        NONE: undefined,
      }),
      { CI: "1", NODE_ENV: "test" },
    )
  })
})
