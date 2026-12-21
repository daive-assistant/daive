import { spawnSync } from "node:child_process"
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readlinkSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs"
import { homedir, tmpdir } from "node:os"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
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

  describe("fake programs", () => {
    /** The fixture program: appends its arguments to `<HOME>/cli-calls.jsonl`. */
    const RECORD = join(import.meta.dirname, "..", "..", "fixtures", "clis", "record.mjs")

    /** A temporary home, gone with the test. */
    const tempHome = Effect.acquireRelease(
      Effect.sync(() => mkdtempSync(join(tmpdir(), "daive-childenv-"))),
      (home) => Effect.sync(() => rmSync(home, { recursive: true })),
    )

    it.effect("puts each in the home's bin, where a child finds it by name", () =>
      Effect.gen(function* () {
        const home = yield* tempHome
        const env = yield* ChildEnv.pipe(
          Effect.provide(
            ChildEnvIsolated(home, [
              { name: "record", program: RECORD },
              { name: "record-url", program: pathToFileURL(RECORD).href },
            ]),
          ),
        )
        for (const name of ["record", "record-url"]) {
          const ran = spawnSync(name, ["one", "two words", "it's"], {
            env: { ...env.base },
            encoding: "utf8",
          })
          assert.strictEqual(ran.status, 0, ran.stderr)
          assert.strictEqual(ran.stdout, JSON.stringify(["one", "two words", "it's"]))
        }
        const calls = readFileSync(join(isolatedUserHome(home), "cli-calls.jsonl"), "utf8")
        assert.strictEqual(calls.trim().split("\n").length, 2)
        // Still no real Claude Code on the way.
        const folders = (env.base.PATH ?? "").split(":")
        assert.isFalse(folders.some((folder) => existsSync(join(folder, "claude"))))
      }).pipe(Effect.scoped),
    )

    it.effect("removes one a start made before that is no longer declared, and nothing else", () =>
      Effect.gen(function* () {
        const home = yield* tempHome
        yield* ChildEnv.pipe(
          Effect.provide(ChildEnvIsolated(home, [{ name: "record", program: RECORD }])),
        )
        writeFileSync(join(home, "bin", "mine"), "#!/bin/sh\n", { mode: 0o755 })
        yield* ChildEnv.pipe(Effect.provide(ChildEnvIsolated(home)))
        assert.isFalse(existsSync(join(home, "bin", "record")))
        assert.isTrue(existsSync(join(home, "bin", "mine")))
        assert.isTrue(existsSync(join(home, "bin", "node")))
      }).pipe(Effect.scoped),
    )

    it.effect("refuses claude, node, a path as a name, two of one name and a missing file", () =>
      Effect.gen(function* () {
        const home = yield* tempHome
        const refused = [
          [{ name: "claude", program: RECORD }],
          [{ name: "node", program: RECORD }],
          [{ name: "../escape", program: RECORD }],
          [
            { name: "twice", program: RECORD },
            { name: "twice", program: RECORD },
          ],
          [{ name: "missing", program: join(home, "nowhere.mjs") }],
          [{ name: "relative", program: "record.mjs" }],
        ]
        for (const clis of refused) {
          const exit = yield* Effect.exit(
            ChildEnv.pipe(Effect.provide(ChildEnvIsolated(home, clis))),
          )
          assert.isTrue(exit._tag === "Failure", JSON.stringify(clis))
        }
        assert.isFalse(existsSync(join(home, "bin", "claude")))
      }).pipe(Effect.scoped),
    )
  })
})
