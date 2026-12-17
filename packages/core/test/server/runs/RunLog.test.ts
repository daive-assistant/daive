import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import { Effect, FileSystem, Layer, Redacted } from "effect"
import { Home, Redactor } from "../../../src/server/platform/index.ts"
import { RunLog } from "../../../src/server/runs/index.ts"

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
})
