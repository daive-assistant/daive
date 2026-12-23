import { isTextKey, literal, type Refused } from "@daive/sdk/contracts"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it, vi } from "@effect/vitest"
import { Effect, FileSystem, Layer, type Path } from "effect"
import { Home } from "../../../src/server/platform/index.ts"
import {
  BY_ME,
  GitFailed,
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
/** The sessions held in each folder, whatever they do, for the `BusyCheckouts` of the test. */
const heldIn = new Map<string, string>()
/** Whether git fails to compare two branches (`rev-list --left-right`), as on a busy machine. */
let distanceFails = false

type Needs = Workspaces | Worktrees | GitRunner | FileSystem.FileSystem | Path.Path

/** Runs `test` with the workspaces context on a fresh home and the real git. */
const withWorkspaces = <A, E>(test: (root: string) => Effect.Effect<A, E, Needs>) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const root = yield* fs.realPath(yield* fs.makeTempDirectoryScoped({ prefix: "daive-trees-" }))
    busyFolders.clear()
    heldIn.clear()
    distanceFails = false
    const context = WorkspacesLive.pipe(
      Layer.provideMerge(
        WorkspacePortsAt(root, {
          busy: (path) => busyFolders.has(path),
          held: (path, except) => heldIn.has(path) && heldIn.get(path) !== except,
          around: (run) => (cwd, args, options) =>
            distanceFails && args.includes("--left-right")
              ? Effect.fail(new GitFailed({ message: literal("timed out"), exitCode: null }))
              : run(cwd, args, options),
        }),
      ),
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

describe("placing a session (Workspaces.place)", () => {
  it.live("in the workspace's own folder", () =>
    withWorkspaces((root) =>
      Effect.gen(function* () {
        const { repo } = yield* apiWorkspace(root)
        const placed = yield* (yield* Workspaces).place("api", { _tag: "Main" }, BY_ME)
        assert.deepStrictEqual(placed, { workspace: "api", checkout: { _tag: "Main" }, path: repo })
      }),
    ),
  )

  it.live("in a new isolated worktree under the root, then the same one again", () =>
    withWorkspaces((root) =>
      Effect.gen(function* () {
        const { repo } = yield* apiWorkspace(root)
        const workspaces = yield* Workspaces
        const placed = yield* workspaces.place("api", isolated("ABC-12"), BY_ME)
        assert.strictEqual(placed.path, `${repo}/.claude/worktrees/ABC-12`)
        assert.strictEqual(
          (yield* git(placed.path, ["symbolic-ref", "--short", "HEAD"])).trim(),
          "abc-12",
        )

        // Reused: one worktree per branch.
        const again = yield* workspaces.place("api", isolated("ABC-12"), BY_ME)
        assert.strictEqual(again.path, placed.path)

        const [listed] = yield* (yield* Worktrees).list("api")
        assert.strictEqual(listed?.prepared?.state, "ready")
        const { prepared: _, ...row } = listed ?? { prepared: null }
        assert.deepStrictEqual(row, {
          workspace: "api",
          path: placed.path,
          branch: "abc-12",
          owned: true,
          locked: null,
          prunable: false,
          ahead: 0,
          behind: 0,
          dirty: 0,
          // Nothing answers on its ports in a test.
          answering: [],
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
        const made = yield* workspaces.place("api", isolated("x", "feat/x"), BY_ME)
        const existing = yield* workspaces.place(
          "api",
          {
            _tag: "Existing",
            branch: "feat/x",
            path: made.path,
          },
          BY_ME,
        )
        assert.strictEqual(existing.path, made.path)
        const missing = yield* Effect.flip(
          workspaces.place("api", { _tag: "Existing", branch: "nope", path: "/nowhere" }, BY_ME),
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
        const placed = yield* workspaces.place("api", isolated("fix", "fix", "release"), BY_ME)
        const yes = yield* Effect.flatMap(FileSystem.FileSystem, (fs) =>
          fs.exists(`${placed.path}/release.md`),
        )
        assert.isTrue(yes)
        const noBase = yield* Effect.flip(
          workspaces.place("api", isolated("y", "y", "nope"), BY_ME),
        )
        assert.strictEqual(keyOf(noBase), "core.workspaces.baseMissing")
        const badName = yield* Effect.flip(workspaces.place("api", isolated("z", "-z"), BY_ME))
        assert.strictEqual(keyOf(badName), "core.workspaces.branchInvalid")
        const onMain = yield* Effect.flip(workspaces.place("api", isolated("main", "main"), BY_ME))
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
        const placed = yield* workspaces.place(
          "api",
          { _tag: "Branch", branch: "feat/login" },
          BY_ME,
        )
        assert.strictEqual(placed.path.endsWith("/.claude/worktrees/feat-login"), true)
        assert.strictEqual(
          (yield* git(placed.path, ["rev-parse", "--abbrev-ref", "@{upstream}"])).trim(),
          "origin/feat/login",
        )

        // A new commit on origin: the same worktree, fast-forwarded.
        yield* commit(colleague, { "login.ts": "2\n" })
        yield* git(colleague, ["push", "--quiet", "origin", "feat/login"])
        const again = yield* workspaces.place(
          "api",
          { _tag: "Branch", branch: "feat/login" },
          BY_ME,
        )
        assert.strictEqual(again.path, placed.path)
        const content = yield* Effect.flatMap(FileSystem.FileSystem, (fs) =>
          fs.readFileString(`${placed.path}/login.ts`),
        )
        assert.strictEqual(content, "2\n")

        const missing = yield* Effect.flip(
          workspaces.place("api", { _tag: "Branch", branch: "feat/none" }, BY_ME),
        )
        assert.strictEqual(keyOf(missing), "core.workspaces.remoteBranchMissing")
      }),
    ),
  )

  it.live("on a ref that is no branch of the remote: read, followed by no branch", () =>
    withWorkspaces((root) =>
      Effect.gen(function* () {
        const { repo, origin } = yield* apiWorkspace(root)
        const colleague = yield* cloneOf(root, origin, "colleague")
        yield* git(colleague, ["switch", "--quiet", "--create", "theirs"])
        yield* commit(colleague, { "fork.ts": "1\n" })
        yield* git(colleague, ["push", "--quiet", "origin", "theirs:refs/pull/7/head"])
        const head = (yield* git(colleague, ["rev-parse", "HEAD"])).trim()

        const checkout = { _tag: "Branch", branch: "pull-7", ref: "refs/pull/7/head" } as const
        const placed = yield* (yield* Workspaces).place("api", checkout, BY_ME)
        assert.strictEqual((yield* git(placed.path, ["rev-parse", "HEAD"])).trim(), head)
        const upstream = ["for-each-ref", "--format=%(upstream)", "refs/heads/pull-7"]
        assert.strictEqual((yield* git(repo, upstream)).trim(), "")

        const flag = { ...checkout, ref: "--upload-pack=x" }
        const wrong = yield* Effect.flip((yield* Workspaces).place("api", flag, BY_ME))
        assert.strictEqual(keyOf(wrong), "core.workspaces.branchInvalid")
      }),
    ),
  )

  it.live(
    "on five remote branches of one repository at once, as sessions opened together place them",
    () =>
      withWorkspaces((root) =>
        Effect.gen(function* () {
          const { origin } = yield* apiWorkspace(root)
          const colleague = yield* cloneOf(root, origin, "colleague")
          const branches = ["review-1", "review-2", "review-3", "review-4", "review-5"]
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
            (branch) => workspaces.place("api", { _tag: "Branch", branch }, BY_ME),
            { concurrency: "unbounded" },
          )
          assert.deepStrictEqual(
            placed.map((one) => one.path.split("/").at(-1)),
            branches,
          )
          for (const one of placed) {
            const upstream = yield* git(one.path, ["rev-parse", "--abbrev-ref", "@{upstream}"])
            assert.match(upstream, /^origin\/review-\d/)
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
          (yield* Workspaces).place("api", { _tag: "Branch", branch: "feat/y" }, BY_ME),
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

  it.live("keeps a local branch git could not compare with origin's, never resets it", () =>
    withWorkspaces((root) =>
      Effect.gen(function* () {
        const { repo, origin } = yield* apiWorkspace(root)
        const colleague = yield* cloneOf(root, origin, "colleague")
        yield* git(colleague, ["switch", "--quiet", "--create", "feat/z"])
        yield* commit(colleague, { "z.ts": "theirs\n" })
        yield* git(colleague, ["push", "--quiet", "origin", "feat/z"])
        yield* git(repo, ["fetch", "--quiet", "origin", "feat/z"])
        yield* git(repo, ["branch", "feat/z", "FETCH_HEAD"])
        yield* git(repo, ["switch", "--quiet", "feat/z"])
        yield* commit(repo, { "mine.ts": "unpushed\n" })
        yield* git(repo, ["switch", "--quiet", "main"])
        const mine = (yield* git(repo, ["rev-parse", "refs/heads/feat/z"])).trim()

        distanceFails = true
        const placed = yield* (yield* Workspaces).place(
          "api",
          {
            _tag: "Branch",
            branch: "feat/z",
          },
          BY_ME,
        )
        assert.strictEqual((yield* git(placed.path, ["rev-parse", "HEAD"])).trim(), mine)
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
        const notGit = yield* Effect.flip(workspaces.place("notes", isolated("a"), BY_ME))
        assert.strictEqual(keyOf(notGit), "core.workspaces.notGit")
        yield* fs.remove(`${root}/notes`)
        const gone = yield* Effect.flip(workspaces.place("notes", { _tag: "Main" }, BY_ME))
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
        const placed = yield* (yield* Workspaces).place("api", isolated("abc-1"), BY_ME)
        const worktrees = yield* Worktrees
        yield* worktrees.remove("api", { path: placed.path, branch: "abc-1" })
        const fs = yield* FileSystem.FileSystem
        assert.isFalse(yield* fs.exists(placed.path))
        assert.strictEqual(yield* git(repo, ["branch", "--list", "abc-1"]), "")
        assert.deepStrictEqual(yield* worktrees.list("api"), [])
      }),
    ),
  )

  it.live("refuses with changed or untracked files", () =>
    withWorkspaces((root) =>
      Effect.gen(function* () {
        yield* apiWorkspace(root)
        const placed = yield* (yield* Workspaces).place("api", isolated("abc-2"), BY_ME)
        yield* write(placed.path, { "notes.md": "draft\n" })
        const error = yield* Effect.flip(
          (yield* Worktrees).remove("api", { path: placed.path, branch: "abc-2" }),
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
        const placed = yield* (yield* Workspaces).place("api", isolated("abc-3"), BY_ME)
        yield* commit(placed.path, { "work.ts": "1\n" })
        const worktrees = yield* Worktrees
        const error = yield* Effect.flip(
          worktrees.remove("api", { path: placed.path, branch: "abc-3" }),
        )
        assert.strictEqual(keyOf(error), "core.workspaces.removal.unpushed")
        // Once pushed, it may go.
        yield* git(placed.path, ["push", "--quiet", "origin", "abc-3"])
        yield* worktrees.remove("api", { path: placed.path, branch: "abc-3" })
      }),
    ),
  )

  it.live("refuses a detached one whose commits no branch, remote or tag holds", () =>
    withWorkspaces((root) =>
      Effect.gen(function* () {
        const { repo } = yield* apiWorkspace(root)
        const placed = yield* (yield* Workspaces).place("api", isolated("abc-9"), BY_ME)
        yield* git(placed.path, ["switch", "--quiet", "--detach"])
        yield* commit(placed.path, { "work.ts": "1\n" })
        const worktrees = yield* Worktrees
        const error = yield* Effect.flip(
          worktrees.remove("api", { path: placed.path, branch: null }),
        )
        assert.strictEqual(keyOf(error), "core.workspaces.removal.unpushed")
        const fs = yield* FileSystem.FileSystem
        assert.isTrue(yield* fs.exists(`${placed.path}/work.ts`))
        // Once a branch holds them, it may go.
        yield* git(placed.path, ["branch", "kept"])
        yield* worktrees.remove("api", { path: placed.path, branch: null })
        assert.isFalse(yield* fs.exists(placed.path))
        assert.include(yield* git(repo, ["branch", "--list", "kept"]), "kept")
      }),
    ),
  )

  it.live("keeps a branch Daive did not make: one that existed, or one switched to", () =>
    withWorkspaces((root) =>
      Effect.gen(function* () {
        const { repo } = yield* apiWorkspace(root)
        yield* git(repo, ["branch", "feat/old", "main"])
        const workspaces = yield* Workspaces
        const worktrees = yield* Worktrees
        const reused = yield* workspaces.place("api", isolated("old", "feat/old"), BY_ME)
        yield* worktrees.remove("api", { path: reused.path, branch: "feat/old" })
        assert.include(yield* git(repo, ["branch", "--list", "feat/old"]), "feat/old")

        const made = yield* workspaces.place("api", isolated("abc-10"), BY_ME)
        yield* git(made.path, ["switch", "--quiet", "--create", "feat/mine"])
        yield* worktrees.remove("api", { path: made.path, branch: "feat/mine" })
        assert.include(yield* git(repo, ["branch", "--list", "feat/mine"]), "feat/mine")
      }),
    ),
  )

  it.live("refuses while another session is held in it, idle; not for the one closing", () =>
    withWorkspaces((root) =>
      Effect.gen(function* () {
        yield* apiWorkspace(root)
        const placed = yield* (yield* Workspaces).place("api", isolated("abc-11"), BY_ME)
        heldIn.set(placed.path, "other")
        const worktrees = yield* Worktrees
        const error = yield* Effect.flip(
          worktrees.remove(
            "api",
            { path: placed.path, branch: "abc-11" },
            { closing: "closing", force: true },
          ),
        )
        assert.strictEqual(keyOf(error), "core.workspaces.removal.busy")
        heldIn.set(placed.path, "closing")
        yield* worktrees.remove(
          "api",
          { path: placed.path, branch: "abc-11" },
          { closing: "closing" },
        )
      }),
    ),
  )

  it.live("refuses while a session works in it", () =>
    withWorkspaces((root) =>
      Effect.gen(function* () {
        yield* apiWorkspace(root)
        const placed = yield* (yield* Workspaces).place("api", isolated("abc-4"), BY_ME)
        busyFolders.add(placed.path)
        const error = yield* Effect.flip(
          (yield* Worktrees).remove("api", { path: placed.path, branch: "abc-4" }),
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
        const placed = yield* (yield* Workspaces).place("api", isolated("abc-5"), BY_ME)
        yield* commit(placed.path, { "work.ts": "1\n" })
        yield* write(placed.path, { "notes.md": "draft\n" })
        yield* (yield* Worktrees).remove(
          "api",
          { path: placed.path, branch: "abc-5" },
          { force: true },
        )
        const fs = yield* FileSystem.FileSystem
        assert.isFalse(yield* fs.exists(placed.path))
        assert.include(yield* git(repo, ["branch", "--list", "abc-5"]), "abc-5")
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
        const placed = yield* (yield* Workspaces).place("api", isolated("abc-6"), BY_ME)
        busyFolders.add(placed.path)
        const error = yield* Effect.flip(
          (yield* Worktrees).remove("api", { path: placed.path, branch: "abc-6" }, { force: true }),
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
        const gone = yield* workspaces.place("api", isolated("abc-7"), BY_ME)
        const kept = yield* workspaces.place("api", isolated("abc-8"), BY_ME)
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
