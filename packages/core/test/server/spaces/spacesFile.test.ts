import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import { Effect, FileSystem } from "effect"
import { Home } from "../../../src/server/platform/index.ts"
import { SPACES_FILE_NAME, SPACES_FILE_SPEC } from "../../../src/server/spaces/domain/spacesFile.ts"

/** A file as Daive wrote it before spaces followed views: a Buddy opened, actions let alone. */
const V1 = {
  version: 1,
  spaces: [
    {
      id: "exports",
      name: "Exports",
      note: "CSV first.",
      follows: [
        { _tag: "Group", kind: "linear.issue", group: "p1", label: "Exports", only: "all" },
        { _tag: "Group", kind: "gitlab.merge_request", group: "7", label: "api", only: "linked" },
        { _tag: "Target", ref: { kind: "linear.issue", id: "i1" }, label: "ENG-7" },
      ],
      workspace: "api",
      buddy: "11111111-2222-4333-8444-555555555555",
      awake: true,
      alone: [{ subject: { kind: "agent", name: "fix-ci" }, digest: "abc", at: 12 }],
      alonePerDay: 4,
      parked: false,
      createdAt: 10,
      runs: ["r1", "r2"],
      started: [11, 12],
    },
    {
      id: "api",
      name: "The API",
      note: "",
      follows: [],
      workspace: null,
      buddy: null,
      awake: false,
      alone: [],
      alonePerDay: 10,
      parked: true,
      createdAt: 9,
      runs: [],
      started: [],
    },
  ],
}

describe("spaces.json", () => {
  it.live("read from version 1 keeps Buddy and what I let it do, and loses where it worked", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const directory = yield* fs.makeTempDirectoryScoped({ prefix: "daive-spaces-file-" })
      const path = `${directory}/${SPACES_FILE_NAME}`
      yield* fs.writeFileString(path, JSON.stringify(V1))
      const read = Effect.gen(function* () {
        const file = yield* (yield* Home).file(SPACES_FILE_NAME, SPACES_FILE_SPEC)
        const held = yield* file.read
        yield* file.update((now) => now)
        return held
      }).pipe(Effect.provide(Home.layerAt(directory)))
      const expected = {
        version: 2,
        spaces: V1.spaces.map(({ workspace: _, ...space }) => space),
      }
      assert.deepStrictEqual<unknown>(yield* read, expected)
      // Written back, it reads the same.
      assert.deepStrictEqual(JSON.parse(yield* fs.readFileString(path)), expected)
      assert.deepStrictEqual<unknown>(yield* read, expected)
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )
})
