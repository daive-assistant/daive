import { join } from "node:path"
import { SANDBOX_MARKER_FILE } from "@daive/core/composition"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import { Effect, FileSystem, Schema } from "effect"
import {
  isSeeded,
  markHome,
  SANDBOX_FILE,
  SANDBOX_FILE_SPEC,
  SandboxFile,
  seededIn,
} from "../../src/server/index.ts"

describe("sandbox.json", () => {
  it("is the file the real entry knows a sandbox's home by", () => {
    assert.strictEqual(SANDBOX_FILE, SANDBOX_MARKER_FILE)
  })

  it("takes the mark of the first sandboxes, and says whether a home was seeded", () => {
    const migrated = SANDBOX_FILE_SPEC.migrations[1]({ version: 1, project: "/p" })
    assert.deepStrictEqual(Schema.decodeUnknownSync(SandboxFile)(migrated), {
      version: 2,
      project: "/p",
      seed: null,
      profile: null,
      plugins: [],
      seededAt: null,
    })
    assert.isFalse(seededIn('{"version":1,"project":"/p"}'))
    assert.isFalse(seededIn("not json"))
    assert.isTrue(seededIn('{"version":2,"profile":"ready"}'))
  })

  it.effect("marks a new home, and leaves the mark of a home that has one", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const home = yield* fs.makeTempDirectoryScoped({ prefix: "daive-sandbox-mark-" })
      yield* markHome(home, "/project")
      const marked = Schema.decodeUnknownSync(Schema.fromJsonString(SandboxFile))(
        yield* fs.readFileString(join(home, SANDBOX_FILE)),
      )
      assert.deepStrictEqual([marked.project, marked.profile], ["/project", null])
      assert.isFalse(yield* isSeeded(home))

      const seeded =
        '{"version":2,"project":"/first","seed":"ready","profile":"ready","plugins":[],"seededAt":1}'
      yield* fs.writeFileString(join(home, SANDBOX_FILE), seeded)
      yield* markHome(home, "/other")
      assert.strictEqual(yield* fs.readFileString(join(home, SANDBOX_FILE)), seeded)
      assert.isTrue(yield* isSeeded(home))
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )
})
