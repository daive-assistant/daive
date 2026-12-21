import {
  isTextKey,
  literal,
  type Prepared,
  type Refused,
  type Text,
  WorkspacesMessages,
} from "@daive/sdk/contracts"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it, vi } from "@effect/vitest"
import { Effect, FileSystem, Layer, type Path } from "effect"
import { Home } from "../../../src/server/platform/index.ts"
import {
  BY_ME,
  CloneFailed,
  Cloner,
  type GitRunner,
  type PlaceContext,
  Workspaces,
  WorkspacesLive,
  Worktrees,
} from "../../../src/server/workspaces/index.ts"
import { WorkspacePortsAt } from "./ports.ts"
import { commit, git, makeRepo, write } from "./repos.ts"

// Real git on real repositories: slower than the default 5 s when the machine is busy.
vi.setConfig({ testTimeout: 60_000 })

const keyOf = (text: Text | undefined) =>
  text !== undefined && isTextKey(text) ? text.key.replace("core.workspaces.", "") : null

/** A `Cloner` whose disk clones (a folder copied, as a clone would look) or does not. */
const fakeCloner = (clones: boolean) =>
  Layer.effect(
    Cloner,
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const copy = (from: string, to: string) =>
        Effect.gen(function* () {
          const info = yield* fs.stat(from)
          yield* fs.copyFile(from, to)
          yield* fs.chmod(to, info.mode & 0o7777)
        }).pipe(
          Effect.mapError(() => new CloneFailed({ message: literal("copy"), timedOut: false })),
        )
      return Cloner.of({
        whyNot: () => Effect.succeed(clones ? null : WorkspacesMessages.text("noClone.disk")),
        clone: (from, to) =>
          clones
            ? fs
                .copy(from, to)
                .pipe(
                  Effect.mapError(
                    () => new CloneFailed({ message: literal("clone"), timedOut: false }),
                  ),
                )
            : Effect.fail(new CloneFailed({ message: literal("no"), timedOut: false })),
        copy,
      })
    }),
  )

type Needs = Workspaces | Worktrees | GitRunner | FileSystem.FileSystem | Path.Path

/** The workspaces context on the home of `root`, with `cloner` (the real one by default). */
const contextAt = (root: string, cloner?: Layer.Layer<Cloner, never, FileSystem.FileSystem>) =>
  WorkspacesLive.pipe(
    Layer.provideMerge(
      WorkspacePortsAt(
        root,
        cloner === undefined ? {} : { cloner: cloner.pipe(Layer.provide(NodeServices.layer)) },
      ),
    ),
    Layer.provideMerge(Home.layerAt(`${root}/home`)),
  )

/**
 * The repository `api` as a workspace: it ignores `node_modules/` and `.env.local`, and its main
 * checkout has both (`.env.local` in 0600).
 */
const withApi = <A, E>(
  clones: boolean | "real",
  test: (repo: string, root: string) => Effect.Effect<A, E, Needs>,
) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const root = yield* fs.realPath(yield* fs.makeTempDirectoryScoped({ prefix: "daive-prep-" }))
    const context = contextAt(root, clones === "real" ? undefined : fakeCloner(clones))
    return yield* Effect.gen(function* () {
      const { repo } = yield* makeRepo(root, "api")
      yield* commit(repo, { ".gitignore": "node_modules/\n.env.local\n" }, "Ignore")
      yield* git(repo, ["push", "--quiet", "origin", "main"])
      yield* write(repo, {
        ".env.local": "API_KEY=mine\n",
        "node_modules/left-pad/index.js": "export default 1\n",
      })
      yield* fs.chmod(`${repo}/.env.local`, 0o600)
      yield* (yield* Workspaces).add({ path: repo })
      return yield* test(repo, root)
    }).pipe(Effect.provide(context))
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer))

/** A launch nobody made by hand: a rule's. */
const BY_RULE: PlaceContext = { ...BY_ME, behind: "rule" }

const isolated = (name: string, base: string | null = null) =>
  ({ _tag: "Isolated", name, branch: name, base }) as const

/** The `prepared` of the worktree at `path`. */
const preparedAt = (path: string) =>
  Effect.map(
    Effect.flatMap(Worktrees, (worktrees) => worktrees.list("api")),
    (rows): Prepared | null => rows.find((row) => row.path === path)?.prepared ?? null,
  )

const has = (path: string) => Effect.flatMap(FileSystem.FileSystem, (fs) => fs.exists(path))

/** Pushes `feat/x`, a branch someone else wrote, made from main. */
const pushFeature = (repo: string) =>
  Effect.gen(function* () {
    yield* git(repo, ["switch", "--quiet", "--create", "feat/x"])
    yield* commit(repo, { "src/x.js": "export const x = 1\n" }, "Their work")
    yield* git(repo, ["push", "--quiet", "origin", "feat/x"])
    yield* git(repo, ["switch", "--quiet", "main"])
    yield* git(repo, ["branch", "--quiet", "-D", "feat/x"])
  })

describe("preparing a worktree Daive makes", () => {
  it.live("copies .env.local (its mode kept) and clones node_modules into mine", () =>
    withApi(true, () =>
      Effect.gen(function* () {
        const notes: Array<string> = []
        const placed = yield* (yield* Workspaces).place("api", isolated("abc-1"), {
          ...BY_ME,
          run: "run-1",
          note: (line) => Effect.sync(() => notes.push(line)).pipe(Effect.as(true)),
        })
        const fs = yield* FileSystem.FileSystem
        assert.strictEqual(yield* fs.readFileString(`${placed.path}/.env.local`), "API_KEY=mine\n")
        assert.strictEqual((yield* fs.stat(`${placed.path}/.env.local`)).mode & 0o777, 0o600)
        assert.isTrue(yield* has(`${placed.path}/node_modules/left-pad/index.js`))
        const prepared = yield* preparedAt(placed.path)
        assert.strictEqual(prepared?.state, "ready")
        assert.deepStrictEqual(
          prepared?.copied.map((copy) => copy.path),
          [".env.local"],
        )
        assert.deepStrictEqual(prepared?.cloned, ["node_modules"])
        assert.deepStrictEqual(prepared?.skipped, [])
        assert.isFalse(prepared?.heldBack)
        assert.strictEqual(prepared?.run, "run-1")
        assert.isNotNull(prepared?.endedAt)
        // The run's log says what was done; git sees nothing of it.
        assert.strictEqual(notes[0], "copied .env.local")
        assert.match(notes[1] ?? "", /^cloned node_modules in \d+\.\d s$/)
        assert.match(notes.at(-1) ?? "", /^worktree ready in \d+\.\d s$/)
        assert.strictEqual(yield* git(placed.path, ["status", "--porcelain"]), "")
        // No half-cloned folder is left beside the worktree's git folder.
        const gitDir = (yield* git(placed.path, ["rev-parse", "--absolute-git-dir"])).trim()
        assert.isFalse(yield* has(`${gitDir}/daive-partial`))
      }),
    ),
  )

  it.live("leaves node_modules out where the disk cannot clone, never copied in full", () =>
    withApi(false, () =>
      Effect.gen(function* () {
        const placed = yield* (yield* Workspaces).place("api", isolated("abc-2"), BY_ME)
        assert.isFalse(yield* has(`${placed.path}/node_modules`))
        assert.isTrue(yield* has(`${placed.path}/.env.local`))
        const prepared = yield* preparedAt(placed.path)
        assert.deepStrictEqual(
          prepared?.skipped.map((skip) => [skip.path, keyOf(skip.why)]),
          [["node_modules", "skip.noClone"]],
        )
        assert.deepStrictEqual(prepared?.cloned, [])
      }),
    ),
  )

  it.live("gives no secret to a rule's Branch; my launch there adds it", () =>
    withApi(true, (repo) =>
      Effect.gen(function* () {
        yield* pushFeature(repo)
        const workspaces = yield* Workspaces
        const placed = yield* workspaces.place("api", { _tag: "Branch", branch: "feat/x" }, BY_RULE)
        assert.isFalse(yield* has(`${placed.path}/.env.local`))
        assert.isTrue(yield* has(`${placed.path}/node_modules/left-pad/index.js`))
        const held = yield* preparedAt(placed.path)
        assert.isTrue(held?.heldBack)
        assert.deepStrictEqual(
          held?.skipped.map((skip) => [skip.path, keyOf(skip.why)]),
          [[".env.local", "skip.notMine"]],
        )

        // A plugin's Resume brings nothing more either.
        yield* workspaces.place(
          "api",
          { _tag: "Branch", branch: "feat/x" },
          { ...BY_ME, behind: "nobody" },
        )
        assert.isFalse(yield* has(`${placed.path}/.env.local`))

        // I open it myself: what was held back comes.
        const again = yield* workspaces.place("api", { _tag: "Branch", branch: "feat/x" }, BY_ME)
        assert.strictEqual(again.path, placed.path)
        assert.isTrue(yield* has(`${placed.path}/.env.local`))
        const mine = yield* preparedAt(placed.path)
        assert.isFalse(mine?.heldBack)
        assert.deepStrictEqual(mine?.skipped, [])
        assert.deepStrictEqual(mine?.cloned, ["node_modules"])
        assert.deepStrictEqual(
          mine?.copied.map((copy) => copy.path),
          [".env.local"],
        )
      }),
    ),
  )

  it.live("gives no secret to a rule's isolated worktree on someone else's base", () =>
    withApi(true, (repo) =>
      Effect.gen(function* () {
        yield* pushFeature(repo)
        yield* git(repo, ["fetch", "--quiet", "origin"])
        const workspaces = yield* Workspaces
        const theirs = yield* workspaces.place("api", isolated("y", "origin/feat/x"), BY_RULE)
        assert.isFalse(yield* has(`${theirs.path}/.env.local`))
        assert.isTrue((yield* preparedAt(theirs.path))?.heldBack)

        // A new branch from the default one holds nothing of anyone else: a rule's gets it.
        const fresh = yield* workspaces.place("api", isolated("z"), BY_RULE)
        assert.isTrue(yield* has(`${fresh.path}/.env.local`))
        assert.isFalse((yield* preparedAt(fresh.path))?.heldBack)

        // My launch on the first one adds it.
        yield* workspaces.place("api", isolated("y", "origin/feat/x"), BY_ME)
        assert.isTrue(yield* has(`${theirs.path}/.env.local`))
      }),
    ),
  )

  it.live("gives nothing that the branch does not ignore", () =>
    withApi(true, (repo) =>
      Effect.gen(function* () {
        yield* git(repo, ["switch", "--quiet", "--create", "loose"])
        // Only `.gitignore`: `.env.local` stays out of the branch, which no longer ignores it.
        yield* write(repo, { ".gitignore": "node_modules/\n" })
        yield* git(repo, ["commit", "--quiet", "--message", "Ignore less", "--", ".gitignore"])
        yield* git(repo, ["switch", "--quiet", "main"])
        const placed = yield* (yield* Workspaces).place("api", isolated("w", "loose"), BY_ME)
        assert.isFalse(yield* has(`${placed.path}/.env.local`))
        assert.isTrue(yield* has(`${placed.path}/node_modules/left-pad/index.js`))
        const prepared = yield* preparedAt(placed.path)
        assert.deepStrictEqual(
          prepared?.skipped.map((skip) => [skip.path, keyOf(skip.why)]),
          [[".env.local", "skip.notIgnored"]],
        )
      }),
    ),
  )

  it.live("refuses to remove a worktree whose copied .env.local changed, unless forced", () =>
    withApi(true, () =>
      Effect.gen(function* () {
        const placed = yield* (yield* Workspaces).place("api", isolated("abc-3"), BY_ME)
        const worktrees = yield* Worktrees
        const target = { path: placed.path, branch: "abc-3" }
        yield* write(placed.path, { ".env.local": "API_KEY=changed-here\n" })
        const refused: Refused = yield* Effect.flip(worktrees.remove("api", target))
        assert.strictEqual(keyOf(refused.message), "removal.copiesChanged")
        yield* worktrees.remove("api", target, { force: true })
        assert.isFalse(yield* has(placed.path))
      }),
    ),
  )

  it.live("removes a worktree whose copy is as Daive left it, or gone", () =>
    withApi(true, () =>
      Effect.gen(function* () {
        const workspaces = yield* Workspaces
        const worktrees = yield* Worktrees
        const kept = yield* workspaces.place("api", isolated("abc-4"), BY_ME)
        yield* worktrees.remove("api", { path: kept.path, branch: "abc-4" })
        const gone = yield* workspaces.place("api", isolated("abc-5"), BY_ME)
        yield* (yield* FileSystem.FileSystem).remove(`${gone.path}/.env.local`)
        yield* worktrees.remove("api", { path: gone.path, branch: "abc-5" })
        assert.isFalse(yield* has(gone.path))
      }),
    ),
  )

  it.live("finishes at the next launch a preparation the server stopped in the middle of", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const root = yield* fs.realPath(yield* fs.makeTempDirectoryScoped({ prefix: "daive-prep-" }))
      const made = yield* Effect.gen(function* () {
        const { repo } = yield* makeRepo(root, "api")
        yield* commit(repo, { ".gitignore": "node_modules/\n.env.local\n" }, "Ignore")
        yield* write(repo, { ".env.local": "API_KEY=mine\n" })
        yield* (yield* Workspaces).add({ path: repo })
        // Made, never prepared: as when Daive stops right after `git worktree add`.
        const row = yield* (yield* Worktrees).create("api", {
          name: "cut",
          branch: "cut",
          base: null,
        })
        assert.strictEqual(row.prepared?.state, "preparing")
        return row
      }).pipe(Effect.provide(contextAt(root, fakeCloner(true))))

      // Started again: the preparation reads as interrupted, and my launch there finishes it.
      yield* Effect.gen(function* () {
        assert.strictEqual((yield* preparedAt(made.path))?.state, "interrupted")
        yield* (yield* Workspaces).place(
          "api",
          { _tag: "Existing", branch: "cut", path: made.path },
          BY_ME,
        )
        assert.strictEqual((yield* preparedAt(made.path))?.state, "ready")
        assert.isTrue(yield* has(`${made.path}/.env.local`))
      }).pipe(Effect.provide(contextAt(root, fakeCloner(true))))
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )

  it.live("leaves the workspace's own folder and a worktree Daive did not make alone", () =>
    withApi(true, (repo, root) =>
      Effect.gen(function* () {
        const outside = `${root}/theirs`
        yield* git(repo, ["worktree", "add", "--quiet", "-b", "theirs", outside])
        yield* (yield* Workspaces).place(
          "api",
          { _tag: "Existing", branch: "theirs", path: outside },
          BY_ME,
        )
        assert.isFalse(yield* has(`${outside}/.env.local`))
        assert.isNull(yield* preparedAt(outside))
      }),
    ),
  )

  it.live("clones for real where this disk can, else says why", () =>
    withApi("real", () =>
      Effect.gen(function* () {
        const placed = yield* (yield* Workspaces).place("api", isolated("abc-6"), BY_ME)
        const prepared = yield* preparedAt(placed.path)
        assert.isTrue(yield* has(`${placed.path}/.env.local`))
        if (prepared?.cloned.includes("node_modules") === true) {
          assert.isTrue(yield* has(`${placed.path}/node_modules/left-pad/index.js`))
        } else {
          assert.isFalse(yield* has(`${placed.path}/node_modules`))
          assert.strictEqual(prepared?.skipped[0]?.path, "node_modules")
        }
      }),
    ),
  )
})
