import { isTextKey } from "@daive/sdk/contracts"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it, vi } from "@effect/vitest"
import { Effect, FileSystem, Layer, type Path } from "effect"
import { Home } from "../../../src/server/platform/index.ts"
import { type GitRunner, Workspaces, WorkspacesLive } from "../../../src/server/workspaces/index.ts"
import { WorkspacePortsAt } from "./ports.ts"
import { commit, makeRepo, write } from "./repos.ts"

// Real git on real repositories: slower than the default 5 s when the machine is busy.
vi.setConfig({ testTimeout: 60_000 })

/** Runs `test` with the workspaces context on a fresh home, real git, and the repository `api`. */
const withApi = <A, E>(
  test: (
    repo: string,
  ) => Effect.Effect<A, E, Workspaces | GitRunner | FileSystem.FileSystem | Path.Path>,
) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const root = yield* fs.realPath(yield* fs.makeTempDirectoryScoped({ prefix: "daive-diff-" }))
    const context = WorkspacesLive.pipe(
      Layer.provideMerge(WorkspacePortsAt(root)),
      Layer.provideMerge(Home.layerAt(`${root}/home`)),
    )
    return yield* Effect.gen(function* () {
      const { repo } = yield* makeRepo(root, "api")
      yield* (yield* Workspaces).add({ path: repo })
      return yield* test(repo)
    }).pipe(Effect.provide(context))
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer))

describe("the changes of a checkout (ListCheckoutDiff)", () => {
  it.live("gives each changed file with its counts and its patch, untracked ones too", () =>
    withApi((repo) =>
      Effect.gen(function* () {
        const workspaces = yield* Workspaces
        assert.deepStrictEqual(yield* workspaces.diff("api", null), { files: [], truncated: false })

        yield* write(repo, { "README.md": "# api\nmore\n", "notes/todo.md": "a\nb\n" })
        const fs = yield* FileSystem.FileSystem
        yield* fs.writeFile(`${repo}/logo.bin`, new Uint8Array([0, 1, 2, 0, 255]))
        const diff = yield* workspaces.diff("api", null)
        const byPath = new Map(diff.files.map((file) => [file.path, file]))
        assert.deepInclude(byPath.get("README.md"), {
          status: ".M".replace(".", " "),
          additions: 1,
          deletions: 0,
          truncated: false,
        })
        assert.include(byPath.get("README.md")?.patch ?? "", "+more")
        assert.deepInclude(byPath.get("notes/todo.md"), {
          status: "??",
          additions: 2,
          deletions: 0,
        })
        assert.include(byPath.get("notes/todo.md")?.patch ?? "", "+b")
        assert.isNull(byPath.get("logo.bin")?.patch)
        assert.isFalse(diff.truncated)
      }),
    ),
  )

  it.live("cuts what is too long and says so", () =>
    withApi((repo) =>
      Effect.gen(function* () {
        yield* write(repo, { "big.txt": `${"line\n".repeat(80_000)}` })
        const diff = yield* (yield* Workspaces).diff("api", null)
        const [big] = diff.files
        assert.deepInclude(big, { path: "big.txt", patch: null, truncated: true })
        assert.isTrue(diff.truncated)
      }),
    ),
  )

  it.live("reads a worktree by its branch, and refuses one that is not there", () =>
    withApi(() =>
      Effect.gen(function* () {
        const workspaces = yield* Workspaces
        const placed = yield* workspaces.place("api", {
          _tag: "Isolated",
          name: "abc-1",
          branch: "abc-1",
          base: null,
        })
        yield* commit(placed.path, { "a.ts": "1\n" }).pipe(Effect.ignore)
        yield* write(placed.path, { "a.ts": "2\n" })
        const diff = yield* workspaces.diff("api", "abc-1")
        assert.deepStrictEqual(
          diff.files.map((file) => [file.path, file.additions, file.deletions]),
          [["a.ts", 1, 1]],
        )
        const missing = yield* Effect.flip(workspaces.diff("api", "nope"))
        assert.strictEqual(
          isTextKey(missing.message) ? missing.message.key : null,
          "core.workspaces.worktreeMissing",
        )
      }),
    ),
  )
})
