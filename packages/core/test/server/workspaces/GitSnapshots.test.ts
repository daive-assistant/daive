import { NodeServices } from "@effect/platform-node"
import { assert, describe, it, vi } from "@effect/vitest"
import { Effect, FileSystem, Layer, type Path } from "effect"
import { Home } from "../../../src/server/platform/index.ts"
import { type GitRunner, GitSnapshots } from "../../../src/server/workspaces/index.ts"
import { type PortsOptions, WorkspacePortsAt } from "./ports.ts"
import { commit, git, makeRepo, write } from "./repos.ts"

// Real git on real repositories: slower than the default 5 s when the machine is busy.
vi.setConfig({ testTimeout: 60_000 })

/** Runs `test` on the repository `api`, with the snapshots of a fresh home. */
const withApi = <A, E>(
  test: (
    repo: string,
    root: string,
  ) => Effect.Effect<A, E, GitSnapshots | GitRunner | FileSystem.FileSystem | Path.Path>,
  options: (root: string) => PortsOptions = () => ({}),
) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const root = yield* fs.realPath(yield* fs.makeTempDirectoryScoped({ prefix: "daive-snap-" }))
    const context = GitSnapshots.layer.pipe(
      Layer.provideMerge(WorkspacePortsAt(root, options(root))),
      Layer.provideMerge(Home.layerAt(`${root}/home`)),
    )
    return yield* Effect.gen(function* () {
      const { repo } = yield* makeRepo(root, "api")
      return yield* test(repo, root)
    }).pipe(Effect.provide(context))
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer))

/** What the repository shows of itself: its index's bytes, its status and its refs. */
const stateOf = (repo: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const index = yield* fs.readFile(`${repo}/.git/index`)
    return {
      index: Buffer.from(index).toString("base64"),
      status: yield* git(repo, ["status", "--porcelain=v2", "-z", "--untracked-files=all"]),
      refs: yield* git(repo, ["for-each-ref"]),
      objects: yield* git(repo, ["count-objects"]),
    }
  })

/** The paths and codes of a diff between two snapshots. */
const pathsOf = (repo: string, from: string, to: string) =>
  Effect.gen(function* () {
    const diff = yield* (yield* GitSnapshots).diff(repo, "s1", from, to)
    return Object.fromEntries(diff.files.map((file) => [file.path, file.status]))
  })

describe("snapshots of a checkout (GitSnapshots)", () => {
  it.live("leave the repository as it was: its index, its status, its refs, its objects", () =>
    withApi((repo) =>
      Effect.gen(function* () {
        yield* write(repo, { "README.md": "# api\nchanged\n", "new.txt": "new\n" })
        yield* git(repo, ["add", "README.md"])
        yield* write(repo, { "README.md": "# api\nchanged again\n" })
        const before = yield* stateOf(repo)
        const snapshot = yield* (yield* GitSnapshots).take(repo, "s1")
        assert.match(snapshot.tree, /^[0-9a-f]{40}$/)
        assert.strictEqual(snapshot.root, repo)
        assert.strictEqual(snapshot.skipped, 0)
        assert.strictEqual(snapshot.head, (yield* git(repo, ["rev-parse", "HEAD"])).trim())
        assert.deepStrictEqual(yield* stateOf(repo), before)
      }),
    ),
  )

  it.live("take a checkout whose HEAD names no commit yet: its files, and no head", () =>
    withApi((_repo, root) =>
      Effect.gen(function* () {
        const fresh = `${root}/fresh`
        yield* (yield* FileSystem.FileSystem).makeDirectory(fresh)
        yield* git(fresh, ["init", "--quiet", "--initial-branch=main"])
        yield* write(fresh, { "a.txt": "a\n" })
        const snapshots = yield* GitSnapshots
        const snapshot = yield* snapshots.take(fresh, "s1")
        assert.isNull(snapshot.head)
        assert.strictEqual(snapshot.root, fresh)
        const listed = yield* snapshots.run(fresh, "s1", ["ls-tree", "--name-only", snapshot.tree])
        assert.strictEqual(listed.stdout, "a.txt\n")
      }),
    ),
  )

  it.live("count untracked, deleted and conflicted files; skip one over 1 MiB", () =>
    withApi((repo) =>
      Effect.gen(function* () {
        const snapshots = yield* GitSnapshots
        yield* commit(repo, { "a.txt": "a\n", "gone.txt": "gone\n" })
        const start = yield* snapshots.take(repo, "s1")
        // A conflict: two branches change the same line.
        yield* git(repo, ["checkout", "--quiet", "-b", "other"])
        yield* commit(repo, { "a.txt": "other\n" })
        yield* git(repo, ["checkout", "--quiet", "main"])
        yield* commit(repo, { "a.txt": "main\n" })
        yield* git(repo, ["merge", "--quiet", "other"], { okExitCodes: [0, 1] })
        const fs = yield* FileSystem.FileSystem
        yield* fs.remove(`${repo}/gone.txt`)
        yield* write(repo, { "src/new.ts": "export {}\n", "big.bin": "x".repeat(2 * 1024 * 1024) })
        const now = yield* snapshots.take(repo, "s1")
        assert.strictEqual(now.skipped, 1)
        assert.deepStrictEqual(yield* pathsOf(repo, start.tree, now.tree), {
          "a.txt": " M",
          "gone.txt": " D",
          "src/new.ts": "A ",
        })
        const changed = yield* snapshots.changedFiles(repo, "s1", start.tree, now.tree)
        assert.deepStrictEqual([...changed].toSorted(), ["a.txt", "gone.txt", "src/new.ts"])
        const diff = yield* snapshots.diff(repo, "s1", start.tree, now.tree)
        const added = diff.files.find((file) => file.path === "src/new.ts")
        assert.include(added?.patch ?? "", "+export {}")
        assert.strictEqual(added?.additions, 1)
      }),
    ),
  )

  it.live(
    "see a file rewritten at its size in the second the index was written (a racy entry)",
    () =>
      withApi((repo) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem
          const snapshots = yield* GitSnapshots
          // One second for the file, its entry in the index and the index itself, as when a
          // repository is made and its file rewritten at once: only the content tells them apart.
          const second = new Date(Math.floor(Date.now() / 1000) * 1000 - 60_000)
          yield* write(repo, { "total.txt": "245\n" })
          yield* fs.utimes(`${repo}/total.txt`, second, second)
          yield* git(repo, ["add", "total.txt"])
          yield* git(repo, ["commit", "--quiet", "--message", "Total"])
          const start = yield* snapshots.take(repo, "s1")
          yield* write(repo, { "total.txt": "244\n" })
          yield* fs.utimes(`${repo}/total.txt`, second, second)
          yield* fs.utimes(`${repo}/.git/index`, second, second)
          const now = yield* snapshots.take(repo, "s1")
          const changed = yield* snapshots.changedFiles(repo, "s1", start.tree, now.tree)
          assert.deepStrictEqual([...changed], ["total.txt"])
        }),
      ),
  )

  it.live("take a file gone between the list and the write out of the tree", () =>
    withApi(
      (repo) =>
        Effect.gen(function* () {
          const snapshots = yield* GitSnapshots
          const start = yield* snapshots.take(repo, "s1")
          yield* write(repo, { "README.md": "# api\nedited\n", "flaky.txt": "here\n" })
          const now = yield* snapshots.take(repo, "s1")
          assert.deepStrictEqual(yield* pathsOf(repo, start.tree, now.tree), {
            "README.md": " M",
          })
        }),
      (root) => ({
        around: (run) => (cwd, args, options) =>
          Effect.gen(function* () {
            if (args[0] === "update-index" && cwd.startsWith(root)) {
              const fs = yield* FileSystem.FileSystem
              yield* fs.remove(`${cwd}/flaky.txt`, { force: true }).pipe(Effect.orDie)
            }
            return yield* run(cwd, args, options)
          }).pipe(Effect.provide(NodeServices.layer)),
      }),
    ),
  )

  it.live("keep what Claude committed in the changes since the first snapshot", () =>
    withApi((repo) =>
      Effect.gen(function* () {
        const snapshots = yield* GitSnapshots
        const start = yield* snapshots.take(repo, "s1")
        yield* commit(repo, { "src/invoice.ts": "export const total = 1\n" }, "Claude's commit")
        yield* write(repo, { "README.md": "# api\nnot committed\n" })
        const now = yield* snapshots.take(repo, "s1")
        assert.deepStrictEqual(yield* pathsOf(repo, start.tree, now.tree), {
          "README.md": " M",
          "src/invoice.ts": "A ",
        })
        assert.notStrictEqual(now.head, start.head)
        assert.isTrue(yield* snapshots.has(repo, "s1", start.tree))
        yield* snapshots.forget("s1")
        assert.deepStrictEqual(yield* snapshots.keys, [])
      }),
    ),
  )

  it.live("work in a linked worktree, its objects read from the common repository", () =>
    withApi((repo, root) =>
      Effect.gen(function* () {
        const snapshots = yield* GitSnapshots
        const tree = `${root}/linked`
        yield* git(repo, ["worktree", "add", "--quiet", "-b", "feat", tree])
        const before = yield* stateOf(repo)
        const start = yield* snapshots.take(tree, "s2")
        yield* write(tree, { "src/feature.ts": "export const on = true\n" })
        yield* commit(tree, { "README.md": "# api\nfeature\n" })
        const now = yield* snapshots.take(tree, "s2")
        const diff = yield* snapshots.diff(tree, "s2", start.tree, now.tree)
        assert.deepStrictEqual(diff.files.map((file) => file.path).toSorted(), [
          "README.md",
          "src/feature.ts",
        ])
        // The main checkout is untouched, but for the branch the worktree made.
        const after = yield* stateOf(repo)
        assert.strictEqual(after.index, before.index)
        assert.strictEqual(after.status, before.status)
      }),
    ),
  )
})
