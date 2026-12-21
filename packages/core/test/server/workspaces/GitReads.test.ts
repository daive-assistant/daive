import { isTextKey } from "@daive/sdk/contracts"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it, vi } from "@effect/vitest"
import { Effect, FileSystem, Layer, type Path } from "effect"
import { Home } from "../../../src/server/platform/index.ts"
import {
  BY_ME,
  GitReads,
  type GitRunner,
  Workspaces,
  WorkspacesLive,
} from "../../../src/server/workspaces/index.ts"
import { WorkspacePortsAt } from "./ports.ts"
import { commit, makeRepo, write } from "./repos.ts"

// Real git on real repositories: slower than the default 5 s when the machine is busy.
vi.setConfig({ testTimeout: 60_000 })

/** Runs `test` with the workspaces context on a fresh home, real git, and the repository `api`. */
const withApi = <A, E>(
  test: (
    repo: string,
  ) => Effect.Effect<A, E, Workspaces | GitReads | GitRunner | FileSystem.FileSystem | Path.Path>,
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
        const placed = yield* workspaces.place(
          "api",
          {
            _tag: "Isolated",
            name: "abc-1",
            branch: "abc-1",
            base: null,
          },
          BY_ME,
        )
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

describe("what git ignores in a checkout", () => {
  it.live("lists an ignored folder that holds no tracked file as one entry", () =>
    withApi((repo) =>
      Effect.gen(function* () {
        yield* commit(repo, { ".gitignore": "node_modules/\n.env.local\n" })
        yield* write(repo, {
          ".env.local": "A=1\n",
          "node_modules/left-pad/index.js": "1\n",
          "packages/a/node_modules/b/index.js": "1\n",
          "packages/a/src/index.js": "1\n",
        })
        const reads = yield* GitReads
        const listed = yield* reads.ignored(repo)
        assert.sameDeepMembers(
          [...listed.entries],
          [
            { path: ".env.local", folder: false },
            { path: "node_modules", folder: true },
            { path: "packages/a/node_modules", folder: true },
          ],
        )
        assert.isFalse(listed.truncated)
      }),
    ),
  )

  it.live("tells that the child of a folder that is not there would be ignored", () =>
    withApi((repo) =>
      Effect.gen(function* () {
        yield* commit(repo, { ".gitignore": "node_modules/\n.env.local\n" })
        const reads = yield* GitReads
        const ignored = yield* reads.ignoredOf(repo, [
          "node_modules/.daive-probe",
          "packages/a/node_modules/.daive-probe",
          ".env.local",
          "README.md",
          "dist/.daive-probe",
        ])
        assert.sameMembers(
          [...ignored],
          ["node_modules/.daive-probe", "packages/a/node_modules/.daive-probe", ".env.local"],
        )
        assert.deepStrictEqual([...(yield* reads.ignoredOf(repo, ["README.md"]))], [])
      }),
    ),
  )

  it.live("lists the worktrees root as ignored once Daive made one, under .claude", () =>
    withApi((repo) =>
      Effect.gen(function* () {
        yield* (yield* Workspaces).place(
          "api",
          { _tag: "Isolated", name: "x", branch: "x", base: null },
          BY_ME,
        )
        const listed = yield* (yield* GitReads).ignored(repo)
        // Git lists the root (`/.claude/worktrees/` in `.git/info/exclude`) or what holds it: both
        // are never offered to a new worktree.
        assert.isTrue(
          listed.entries.some(
            (entry) =>
              entry.folder && (entry.path === ".claude" || entry.path === ".claude/worktrees"),
          ),
        )
      }),
    ),
  )
})
