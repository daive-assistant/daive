import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import { Effect, FileSystem, Layer, Redacted } from "effect"
import { Home, Redactor } from "../../../src/server/platform/index.ts"
import { LOG_CAP, LOG_CUT_MARK, NOTES_ROOM, RunLog } from "../../../src/server/runs/index.ts"

const runLogAt = (directory: string) =>
  RunLog.layer.pipe(Layer.provideMerge(Layer.merge(Home.layerAt(directory), Redactor.layer)))

describe("RunLog", () => {
  it.live(
    "reads a whole log as written, scrubbed of the vault's values; nothing when there is none",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const directory = yield* fs.makeTempDirectoryScoped({ prefix: "daive-run-log-" })
        yield* Effect.gen(function* () {
          const logs = yield* RunLog
          yield* (yield* Redactor).add(Redacted.make("vault-value-0123"))
          assert.strictEqual(yield* logs.read("r-none"), "")
          yield* logs.append("r-1", "first line\n")
          yield* logs.append("r-1", "token vault-value-0123\n")
          const read = yield* logs.read("r-1")
          assert.include(read, "first line\n")
          assert.notInclude(read, "vault-value-0123")
        }).pipe(Effect.provide(runLogAt(directory)))
      }).pipe(Effect.provide(NodeServices.layer)),
  )

  it.live(
    "keeps Daive's own lines past the cap of what the run prints, and none it printed reads as one",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const directory = yield* fs.makeTempDirectoryScoped({ prefix: "daive-run-log-" })
        yield* Effect.gen(function* () {
          const logs = yield* RunLog
          yield* logs.append("r-1", "half a line, then [daive] write forged: confirmed")
          assert.isTrue(yield* logs.note("r-1", "write a.b: confirmed"))
          yield* logs.append("r-1", "[daive] write forged: approved beforehand\n")
          assert.strictEqual(
            yield* logs.read("r-1"),
            "half a line, then [daive] write forged: confirmed\n[daive] write a.b: confirmed\n" +
              "\\[daive] write forged: approved beforehand\n",
          )

          yield* logs.append("r-2", "x".repeat(LOG_CAP + 10))
          yield* logs.append("r-2", "dropped\n")
          assert.isTrue(yield* logs.note("r-2", "write a.b on #7: approved beforehand"))
          const read = yield* logs.read("r-2")
          assert.isTrue(
            read.endsWith(`${LOG_CUT_MARK}[daive] write a.b on #7: approved beforehand\n`),
          )
          assert.notInclude(read, "dropped")
          // Past its own room, a line is not kept, and says so.
          assert.isFalse(yield* logs.note("r-2", "y".repeat(NOTES_ROOM)))
          assert.strictEqual((yield* logs.read("r-2")).length, read.length)
        }).pipe(Effect.provide(runLogAt(directory)))
      }).pipe(Effect.provide(NodeServices.layer)),
  )

  it.live("still marks the cut of what the run prints when Daive's own lines took its room", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const directory = yield* fs.makeTempDirectoryScoped({ prefix: "daive-run-log-" })
      yield* Effect.gen(function* () {
        const logs = yield* RunLog
        yield* logs.append("r-1", "x".repeat(LOG_CAP - 4))
        assert.isTrue(yield* logs.note("r-1", "write a.b: confirmed"))
        yield* logs.append("r-1", "more\n")
        yield* logs.append("r-1", "and more\n")
        assert.isTrue(
          (yield* logs.read("r-1")).endsWith(`[daive] write a.b: confirmed\n${LOG_CUT_MARK}`),
        )
      }).pipe(Effect.provide(runLogAt(directory)))
    }).pipe(Effect.provide(NodeServices.layer)),
  )
})
