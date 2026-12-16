import { isTextKey, type Refused } from "@daive/sdk/contracts"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it, vi } from "@effect/vitest"
import { Effect, FileSystem, Layer, type Path } from "effect"
import { Home } from "../../../src/server/platform/index.ts"
import {
  type GitRunner,
  Workspaces,
  WorkspacesLive,
  Worktrees,
} from "../../../src/server/workspaces/index.ts"
import { WorkspacePortsAt } from "./ports.ts"
import { cloneOf, commit, git, makeRepo, write } from "./repos.ts"

// Real git on real repositories: slower than the default 5 s when the machine is busy.
vi.setConfig({ testTimeout: 60_000 })

const keyOf = (error: Refused) => (isTextKey(error.message) ? error.message.key : null)

/** The folders a session works in, for the `BusyCheckouts` of the test. */
const busyFolders = new Set<string>()

type Needs = Workspaces | Worktrees | GitRunner | FileSystem.FileSystem | Path.Path

/** Runs `test` with the workspaces context on a fresh home and the real git. */
const withWorkspaces = <A, E>(test: (root: string) => Effect.Effect<A, E, Needs>) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const root = yield* fs.realPath(yield* fs.makeTempDirectoryScoped({ prefix: "daive-trees-" }))
    busyFolders.clear()
    const context = WorkspacesLive.pipe(
      Layer.provideMerge(WorkspacePortsAt(root, (path) => busyFolders.has(path))),
      Layer.provideMerge(Home.layerAt(`${root}/home`)),
    )
    return yield* test(root).pipe(Effect.provide(context))
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer))

/** The repository `api` added as a workspace. */
const apiWorkspace = (root: string) =>
  Effect.gen(function* () {
    const made = yield* makeRepo(root, "api")
    const workspace = yield* (yield* Workspaces).add({ path: made.repo })
    return { ...made, workspace }
  })

const isolated = (name: string, branch = name.toLowerCase(), base: string | null = null) =>
  ({ _tag: "Isolated", name, branch, base }) as const

describe("placing a run (Workspaces.place)", () => {
  it.live("in the workspace's own folder", () =>
    withWorkspaces((root) =>
      Effect.gen(function* () {
        const { repo } = yield* apiWorkspace(root)
        const placed = yield* (yield* Workspaces).place("api", { _tag: "Main" })
        assert.deepStrictEqual(placed, { workspace: "api", checkout: { _tag: "Main" }, path: repo })
      }),
    ),
  )

  it.live("in a new isolated worktree under the root, then the same one again", () =>
    withWorkspaces((root) =>
      Effect.gen(function* () {
        const { repo } = yield* apiWorkspace(root)
        const workspaces = yield* Workspaces
        const placed = yield* workspaces.place("api", isolated("AMP-12"))
        assert.strictEqual(placed.path, `${repo}/.claude/worktrees/AMP-12`)
        assert.strictEqual(
          (yield* git(placed.path, ["symbolic-ref", "--short", "HEAD"])).trim(),
          "amp-12",
        )

        // Reused: one worktree per branch.
        const again = yield* workspaces.place("api", isolated("AMP-12"))
        assert.strictEqual(again.path, placed.path)

        const [row] = yield* (yield* Worktrees).list("api")
        assert.deepStrictEqual(row, {
          workspace: "api",
          path: placed.path,
          branch: "amp-12",
          owned: true,
          locked: null,
          prunable: false,
          ahead: 0,
          behind: 0,
          dirty: 0,
        })

        // The root is kept out of the main checkout's status.
        const status = yield* git(repo, ["status", "--porcelain"])
        assert.strictEqual(status, "")
        const git_ = yield* workspaces.git("api")
        assert.deepStrictEqual(git_.status?.files, [])
        assert.strictEqual(git_.worktrees.length, 1)
        assert.isNull(git_.failure)
      }),
    ),
  )

  it.live("in a worktree that exists, and refuses one that does not", () =>
    withWorkspaces((root) =>
      Effect.gen(function* () {
        yield* apiWorkspace(root)
        const workspaces = yield* Workspaces
        const made = yield* workspaces.place("api", isolated("x", "feat/x"))
        const existing = yield* workspaces.place("api", {
          _tag: "Existing",
          branch: "feat/x",
          path: made.path,
        })
        assert.strictEqual(existing.path, made.path)
        const missing = yield* Effect.flip(
          workspaces.place("api", { _tag: "Existing", branch: "nope", path: "/nowhere" }),
        )
        assert.strictEqual(keyOf(missing), "core.workspaces.worktreeMissing")
      }),
    ),
  )

  it.live("from a base branch, and refuses a base or a branch name that cannot be", () =>
    withWorkspaces((root) =>
      Effect.gen(function* () {
        const { repo } = yield* apiWorkspace(root)
        yield* git(repo, ["switch", "--quiet", "--create", "release"])
        yield* commit(repo, { "release.md": "r\n" })
        yield* git(repo, ["switch", "--quiet", "main"])
        const workspaces = yield* Workspaces
        const placed = yield* workspaces.place("api", isolated("fix", "fix", "release"))
        const yes = yield* Effect.flatMap(FileSystem.FileSystem, (fs) =>
          fs.exists(`${placed.path}/release.md`),
        )
        assert.isTrue(yes)
        const noBase = yield* Effect.flip(workspaces.place("api", isolated("y", "y", "nope")))
        assert.strictEqual(keyOf(noBase), "core.workspaces.baseMissing")
        const badName = yield* Effect.flip(workspaces.place("api", isolated("z", "-z")))
        assert.strictEqual(keyOf(badName), "core.workspaces.branchInvalid")
        const onMain = yield* Effect.flip(workspaces.place("api", isolated("main", "main")))
        assert.strictEqual(keyOf(onMain), "core.workspaces.branchInMain")
      }),
    ),
  )

  it.live("on a remote branch: fetched, tracked, reused, kept up to date", () =>
    withWorkspaces((root) =>
      Effect.gen(function* () {
        const { origin } = yield* apiWorkspace(root)
        const colleague = yield* cloneOf(root, origin, "colleague")
        yield* git(colleague, ["switch", "--quiet", "--create", "feat/login"])
        yield* commit(colleague, { "login.ts": "1\n" })
        yield* git(colleague, ["push", "--quiet", "origin", "feat/login"])

        const workspaces = yield* Workspaces
        const placed = yield* workspaces.place("api", { _tag: "Branch", branch: "feat/login" })
        assert.strictEqual(placed.path.endsWith("/.claude/worktrees/feat-login"), true)
        assert.strictEqual(
          (yield* git(placed.path, ["rev-parse", "--abbrev-ref", "@{upstream}"])).trim(),
          "origin/feat/login",
        )

        // A new commit on origin: the same worktree, fast-forwarded.
        yield* commit(colleague, { "login.ts": "2\n" })
        yield* git(colleague, ["push", "--quiet", "origin", "feat/login"])
        const again = yield* workspaces.place("api", { _tag: "Branch", branch: "feat/login" })
        assert.strictEqual(again.path, placed.path)
        const content = yield* Effect.flatMap(FileSystem.FileSystem, (fs) =>
          fs.readFileString(`${placed.path}/login.ts`),
        )
        assert.strictEqual(content, "2\n")

        const missing = yield* Effect.flip(
          workspaces.place("api", { _tag: "Branch", branch: "feat/none" }),
        )
        assert.strictEqual(keyOf(missing), "core.workspaces.remoteBranchMissing")
      }),
    ),
  )

  it.live("on five remote branches of one repository at once, as a batch launches them", () =>
    withWorkspaces((root) =>
      Effect.gen(function* () {
        const { origin } = yield* apiWorkspace(root)
        const colleague = yield* cloneOf(root, origin, "colleague")
        const branches = ["mr-1", "mr-2", "mr-3", "mr-4", "mr-5"]
        for (const branch of branches) {
          yield* git(colleague, ["switch", "--quiet", "--create", branch, "main"])
          yield* commit(colleague, { [`${branch}.ts`]: "1\n" })
          yield* git(colleague, ["push", "--quiet", "origin", branch])
        }
        // Each fetches its branch and writes its upstream to .git/config, under git's lock file:
        // side by side, they would refuse each other.
        const workspaces = yield* Workspaces
        const placed = yield* Effect.forEach(
          branches,
          (branch) => workspaces.place("api", { _tag: "Branch", branch }),
          { concurrency: "unbounded" },
        )
        assert.deepStrictEqual(
          placed.map((one) => one.path.split("/").at(-1)),
          branches,
        )
        for (const one of placed) {
          const upstream = yield* git(one.path, ["rev-parse", "--abbrev-ref", "@{upstream}"])
          assert.match(upstream, /^origin\/mr-\d/)
        }
      }),
    ),
  )

  it.live("refuses a remote branch that diverged from the local one", () =>
    withWorkspaces((root) =>
      Effect.gen(function* () {
        const { repo, origin } = yield* apiWorkspace(root)
        const colleague = yield* cloneOf(root, origin, "colleague")
        yield* git(colleague, ["switch", "--quiet", "--create", "feat/y"])
        yield* commit(colleague, { "y.ts": "theirs\n" })
        yield* git(colleague, ["push", "--quiet", "origin", "feat/y"])
        yield* git(repo, ["branch", "feat/y", "main"])
        yield* git(repo, ["switch", "--quiet", "feat/y"])
        yield* commit(repo, { "y.ts": "mine\n" })
        yield* git(repo, ["switch", "--quiet", "main"])

        const error = yield* Effect.flip(
          (yield* Workspaces).place("api", { _tag: "Branch", branch: "feat/y" }),
        )
        assert.strictEqual(keyOf(error), "core.workspaces.diverged")
        assert.deepStrictEqual(isTextKey(error.message) ? error.message.params : null, {
          branch: "feat/y",
          ahead: 1,
          behind: 1,
        })
      }),
    ),
  )

  it.live("refuses a workspace whose folder is gone, or that is no repository", () =>
    withWorkspaces((root) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        yield* fs.makeDirectory(`${root}/notes`)
        const workspaces = yield* Workspaces
        const notes = yield* workspaces.add({ path: `${root}/notes` })
        assert.strictEqual(notes.kind, "folder")
        const notGit = yield* Effect.flip(workspaces.place("notes", isolated("a")))
        assert.strictEqual(keyOf(notGit), "core.workspaces.notGit")
        yield* fs.remove(`${root}/notes`)
        const gone = yield* Effect.flip(workspaces.place("notes", { _tag: "Main" }))
        assert.strictEqual(keyOf(gone), "core.workspaces.unavailable")
      }),
    ),
  )
})

describe("removing a worktree (Worktrees.remove), nothing lost", () => {
  it.live("removes a clean one Daive created, and its branch", () =>
    withWorkspaces((root) =>
      Effect.gen(function* () {
        const { repo } = yield* apiWorkspace(root)
        const placed = yield* (yield* Workspaces).place("api", isolated("amp-1"))
        const worktrees = yield* Worktrees
        yield* worktrees.remove("api", { path: placed.path, branch: "amp-1" })
        const fs = yield* FileSystem.FileSystem
        assert.isFalse(yield* fs.exists(placed.path))
        assert.strictEqual(yield* git(repo, ["branch", "--list", "amp-1"]), "")
        assert.deepStrictEqual(yield* worktrees.list("api"), [])
      }),
    ),
  )

  it.live("refuses with changed or untracked files", () =>
    withWorkspaces((root) =>
      Effect.gen(function* () {
        yield* apiWorkspace(root)
        const placed = yield* (yield* Workspaces).place("api", isolated("amp-2"))
        yield* write(placed.path, { "notes.md": "draft\n" })
        const error = yield* Effect.flip(
          (yield* Worktrees).remove("api", { path: placed.path, branch: "amp-2" }),
        )
        assert.strictEqual(keyOf(error), "core.workspaces.removal.changed")
        const fs = yield* FileSystem.FileSystem
        assert.isTrue(yield* fs.exists(`${placed.path}/notes.md`))
      }),
    ),
  )

  it.live("refuses with commits that are on no other branch or remote", () =>
    withWorkspaces((root) =>
      Effect.gen(function* () {
        yield* apiWorkspace(root)
        const placed = yield* (yield* Workspaces).place("api", isolated("amp-3"))
        yield* commit(placed.path, { "work.ts": "1\n" })
        const worktrees = yield* Worktrees
        const error = yield* Effect.flip(
          worktrees.remove("api", { path: placed.path, branch: "amp-3" }),
        )
        assert.strictEqual(keyOf(error), "core.workspaces.removal.unpushed")
        // Once pushed, it may go.
        yield* git(placed.path, ["push", "--quiet", "origin", "amp-3"])
        yield* worktrees.remove("api", { path: placed.path, branch: "amp-3" })
      }),
    ),
  )

  it.live("refuses while a session works in it", () =>
    withWorkspaces((root) =>
      Effect.gen(function* () {
        yield* apiWorkspace(root)
        const placed = yield* (yield* Workspaces).place("api", isolated("amp-4"))
        busyFolders.add(placed.path)
        const error = yield* Effect.flip(
          (yield* Worktrees).remove("api", { path: placed.path, branch: "amp-4" }),
        )
        assert.strictEqual(keyOf(error), "core.workspaces.removal.busy")
      }),
    ),
  )

  it.live(
    "refuses one Daive did not create, the main folder, or a branch that does not match",
    () =>
      withWorkspaces((root) =>
        Effect.gen(function* () {
          const { repo } = yield* apiWorkspace(root)
          const theirs = `${repo}/.claude/worktrees/theirs`
          yield* git(repo, ["worktree", "add", "--quiet", "-b", "theirs", theirs])
          const worktrees = yield* Worktrees
          const listed = yield* worktrees.list("api")
          assert.isFalse(listed[0]?.owned)
          const notOwned = yield* Effect.flip(
            worktrees.remove("api", { path: theirs, branch: "theirs" }),
          )
          assert.strictEqual(keyOf(notOwned), "core.workspaces.removal.notOwned")
          const main = yield* Effect.flip(worktrees.remove("api", { path: repo, branch: "main" }))
          assert.strictEqual(keyOf(main), "core.workspaces.removal.main")
          const other = yield* Effect.flip(
            worktrees.remove("api", { path: theirs, branch: "main" }),
          )
          assert.strictEqual(keyOf(other), "core.workspaces.removal.notFound")
        }),
      ),
  )
})

describe("forcing a removal, and pruning (Worktrees.remove force, Worktrees.prune)", () => {
  it.live("forced, removes changes, keeps a branch with unpushed commits", () =>
    withWorkspaces((root) =>
      Effect.gen(function* () {
        const { repo } = yield* apiWorkspace(root)
        const placed = yield* (yield* Workspaces).place("api", isolated("amp-5"))
        yield* commit(placed.path, { "work.ts": "1\n" })
        yield* write(placed.path, { "notes.md": "draft\n" })
        yield* (yield* Worktrees).remove(
          "api",
          { path: placed.path, branch: "amp-5" },
          { force: true },
        )
        const fs = yield* FileSystem.FileSystem
        assert.isFalse(yield* fs.exists(placed.path))
        assert.include(yield* git(repo, ["branch", "--list", "amp-5"]), "amp-5")
      }),
    ),
  )

  it.live("forced, removes one Daive did not create and keeps its branch", () =>
    withWorkspaces((root) =>
      Effect.gen(function* () {
        const { repo } = yield* apiWorkspace(root)
        const theirs = `${root}/elsewhere/theirs`
        yield* git(repo, ["worktree", "add", "--quiet", "-b", "theirs", theirs])
        yield* (yield* Worktrees).remove("api", { path: theirs, branch: "theirs" }, { force: true })
        assert.deepStrictEqual(yield* (yield* Worktrees).list("api"), [])
        assert.include(yield* git(repo, ["branch", "--list", "theirs"]), "theirs")
      }),
    ),
  )

  it.live("forced, still refuses while a session works in it", () =>
    withWorkspaces((root) =>
      Effect.gen(function* () {
        yield* apiWorkspace(root)
        const placed = yield* (yield* Workspaces).place("api", isolated("amp-6"))
        busyFolders.add(placed.path)
        const error = yield* Effect.flip(
          (yield* Worktrees).remove("api", { path: placed.path, branch: "amp-6" }, { force: true }),
        )
        assert.strictEqual(keyOf(error), "core.workspaces.removal.busy")
        const fs = yield* FileSystem.FileSystem
        assert.isTrue(yield* fs.exists(placed.path))
      }),
    ),
  )

  it.live("removes a detached worktree", () =>
    withWorkspaces((root) =>
      Effect.gen(function* () {
        const { repo } = yield* apiWorkspace(root)
        const detached = `${repo}/.claude/worktrees/look`
        yield* git(repo, ["worktree", "add", "--quiet", "--detach", detached])
        const worktrees = yield* Worktrees
        yield* worktrees.remove("api", { path: detached, branch: null }, { force: true })
        assert.deepStrictEqual(yield* worktrees.list("api"), [])
      }),
    ),
  )

  it.live("prunes the worktrees whose folder is gone, and forgets them", () =>
    withWorkspaces((root) =>
      Effect.gen(function* () {
        yield* apiWorkspace(root)
        const workspaces = yield* Workspaces
        const gone = yield* workspaces.place("api", isolated("amp-7"))
        const kept = yield* workspaces.place("api", isolated("amp-8"))
        const fs = yield* FileSystem.FileSystem
        yield* fs.remove(gone.path, { recursive: true })
        const worktrees = yield* Worktrees
        assert.isTrue((yield* worktrees.list("api")).some((it) => it.prunable))
        assert.strictEqual(yield* worktrees.prune("api"), 1)
        const left = yield* worktrees.list("api")
        assert.deepStrictEqual(
          left.map((it) => it.path),
          [kept.path],
        )
        assert.isTrue(left[0]?.owned)
        assert.strictEqual(yield* worktrees.prune("api"), 0)
      }),
    ),
  )
})
