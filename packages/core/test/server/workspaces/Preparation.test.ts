import {
  DEFAULT_WORKTREE_RECIPE,
  isTextKey,
  literal,
  type Prepared,
  type Refused,
  type Run,
  type Text,
  WorkspacesMessages,
  type WorktreeRecipe,
} from "@daive/sdk/contracts"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it, vi } from "@effect/vitest"
import { Effect, FileSystem, Layer, type Path } from "effect"
import { runWorksIn } from "../../../src/server/app/BusyCheckouts.ts"
import { Home } from "../../../src/server/platform/index.ts"
import {
  BY_ME,
  CloneFailed,
  Cloner,
  type GitRunner,
  type PlaceContext,
  Workspaces,
  WorkspacesLive,
  WorktreePreparation,
  Worktrees,
} from "../../../src/server/workspaces/index.ts"
import { type PortsOptions, WorkspacePortsAt } from "./ports.ts"
import { cloneOf, commit, git, makeRepo, write } from "./repos.ts"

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

type Needs =
  | Workspaces
  | Worktrees
  | WorktreePreparation
  | GitRunner
  | FileSystem.FileSystem
  | Path.Path

/**
 * The workspaces context on the home of `root`, with `cloner` (the real one by default) and the
 * ports something answers on (`answering`; none by default).
 */
const contextAt = (
  root: string,
  cloner?: Layer.Layer<Cloner, never, FileSystem.FileSystem>,
  answering: (port: number) => boolean = () => false,
  busy?: PortsOptions["busy"],
) =>
  WorkspacesLive.pipe(
    Layer.provideMerge(
      WorkspacePortsAt(root, {
        answering,
        ...(busy === undefined ? {} : { busy }),
        ...(cloner === undefined ? {} : { cloner: cloner.pipe(Layer.provide(NodeServices.layer)) }),
      }),
    ),
    Layer.provideMerge(Home.layerAt(`${root}/home`)),
  )

/**
 * The repository `api` as a workspace: it ignores `node_modules/` and `.env.local`, and its main
 * checkout has both (`.env.local` in 0600). Nothing works in a folder unless `busy` says so.
 */
const withApi = <A, E>(
  clones: boolean | "real",
  test: (repo: string, root: string) => Effect.Effect<A, E, Needs>,
  answering?: (port: number) => boolean,
  busy?: PortsOptions["busy"],
) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const root = yield* fs.realPath(yield* fs.makeTempDirectoryScoped({ prefix: "daive-prep-" }))
    const context = contextAt(
      root,
      clones === "real" ? undefined : fakeCloner(clones),
      answering,
      busy,
    )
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

const choosing = (...choices: ReadonlyArray<readonly [string, boolean]>): WorktreeRecipe => ({
  ...DEFAULT_WORKTREE_RECIPE,
  choices: choices.map(([name, take]) => ({ name, take })),
})

describe("the recipe I read and switch", () => {
  it.live("leaves node_modules out of the next worktree once I switch it off", () =>
    withApi(true, () =>
      Effect.gen(function* () {
        const workspaces = yield* Workspaces
        const before = yield* workspaces.place("api", isolated("with"), BY_ME)
        assert.isTrue(yield* has(`${before.path}/node_modules/left-pad/index.js`))

        yield* workspaces.update("api", { recipe: choosing(["node_modules", false]) })
        const after = yield* workspaces.place("api", isolated("without"), BY_ME)
        assert.isFalse(yield* has(`${after.path}/node_modules`))
        assert.isTrue(yield* has(`${after.path}/.env.local`))
        // What I left alone is not "left out": nothing is said of it.
        const prepared = yield* preparedAt(after.path)
        assert.deepStrictEqual(prepared?.cloned, [])
        assert.deepStrictEqual(prepared?.skipped, [])
        // The worktree made before is as it was.
        assert.isTrue(yield* has(`${before.path}/node_modules/left-pad/index.js`))
      }),
    ),
  )

  it.live("leaves a secret out when I switch it off, and brings a folder I switch on", () =>
    withApi(true, (repo) =>
      Effect.gen(function* () {
        yield* commit(repo, { ".gitignore": "node_modules/\n.env.local\ndist/\n" }, "Ignore dist")
        yield* git(repo, ["push", "--quiet", "origin", "main"])
        yield* write(repo, { "dist/app.js": "export {}\n" })
        const workspaces = yield* Workspaces
        yield* workspaces.update("api", {
          recipe: choosing([".env.local", false], ["dist", true]),
        })
        const placed = yield* workspaces.place("api", isolated("custom"), BY_ME)
        assert.isFalse(yield* has(`${placed.path}/.env.local`))
        assert.isTrue(yield* has(`${placed.path}/dist/app.js`))
        assert.isTrue(yield* has(`${placed.path}/node_modules/left-pad/index.js`))
        assert.deepStrictEqual((yield* preparedAt(placed.path))?.cloned.toSorted(), [
          "dist",
          "node_modules",
        ])
      }),
    ),
  )

  it.live("keeps the recipe on the workspace, and an absent one reads as the default", () =>
    withApi(true, () =>
      Effect.gen(function* () {
        const workspaces = yield* Workspaces
        assert.deepStrictEqual((yield* workspaces.get("api")).recipe, DEFAULT_WORKTREE_RECIPE)
        const recipe = choosing(["dist", true])
        const updated = yield* workspaces.update("api", { recipe })
        assert.deepStrictEqual(updated.recipe, recipe)
        assert.deepStrictEqual((yield* workspaces.get("api")).recipe, recipe)
      }),
    ),
  )

  it.live("refuses a recipe that does not fit, naming each field", () =>
    withApi(true, () =>
      Effect.gen(function* () {
        const workspaces = yield* Workspaces
        const refused: Refused = yield* Effect.flip(
          workspaces.update("api", {
            recipe: {
              ...DEFAULT_WORKTREE_RECIPE,
              ports: 2,
              env: [
                { name: "PATH", value: "/tmp" },
                { name: "PORT", value: "{port+2}" },
              ],
            },
          }),
        )
        assert.strictEqual(keyOf(refused.message), "recipeRefused")
        assert.deepStrictEqual(
          refused.issues?.map((issue) => issue.at),
          ["recipe.env.0.name", "recipe.env.1.value"],
        )
        assert.deepStrictEqual((yield* workspaces.get("api")).recipe, DEFAULT_WORKTREE_RECIPE)
      }),
    ),
  )
})

describe("previewing what a new worktree gets", () => {
  const preview = Effect.flatMap(WorktreePreparation, (preparation) => preparation.preview("api"))

  it.live("groups what git ignores in the main checkout by name, the taken ones first", () =>
    withApi(true, (repo) =>
      Effect.gen(function* () {
        yield* write(repo, {
          ".env.test": "A=1\n",
          "packages/a/node_modules/x/index.js": "x\n",
          "dist/app.js": "x\n",
        })
        yield* commit(repo, { ".gitignore": "node_modules/\n.env.*\ndist/\n" }, "Ignore more")
        const read = yield* preview
        assert.deepStrictEqual(
          read.groups.map((group) => [group.name, group.files, group.folders]),
          [
            ["node_modules", 0, 2],
            [".env.local", 1, 0],
            [".env.test", 1, 0],
            ["dist", 0, 1],
          ],
        )
        assert.deepStrictEqual(read.groups[0]?.examples, [
          "node_modules",
          "packages/a/node_modules",
        ])
        assert.strictEqual(read.more, 0)
        assert.isFalse(read.truncated)
        assert.isNull(read.noClone)
        assert.isNull(read.last)
      }),
    ),
  )

  it.live("follows the saved recipe in the order, and offers nothing that holds a worktree", () =>
    withApi(true, () =>
      Effect.gen(function* () {
        const workspaces = yield* Workspaces
        yield* workspaces.place("api", isolated("held"), BY_ME)
        yield* workspaces.update("api", { recipe: choosing(["node_modules", false]) })
        const read = yield* preview
        // `.claude/worktrees` is ignored by git here (Daive's own exclude), and holds a worktree.
        assert.deepStrictEqual(
          read.groups.map((group) => group.name),
          [".env.local", "node_modules"],
        )
        assert.strictEqual(
          read.groups.every((group) => !group.examples.some((it) => it.includes(".claude"))),
          true,
        )
        // The last worktree made here, ready.
        assert.isNotNull(read.last)
      }),
    ),
  )

  it.live("says why a disk does not clone", () =>
    withApi(false, () =>
      Effect.gen(function* () {
        const read = yield* preview
        assert.strictEqual(keyOf(read.noClone ?? undefined), "noClone.disk")
      }),
    ),
  )

  it.live("compares the lockfile of the main checkout with the default branch", () =>
    withApi(true, (repo) =>
      Effect.gen(function* () {
        assert.isNull((yield* preview).lockfile)
        yield* commit(repo, { "pnpm-lock.yaml": "lockfileVersion: 9\n" }, "Lock")
        assert.deepStrictEqual((yield* preview).lockfile, { file: "pnpm-lock.yaml", same: true })
        yield* write(repo, { "pnpm-lock.yaml": "lockfileVersion: 10\n" })
        assert.deepStrictEqual((yield* preview).lockfile, { file: "pnpm-lock.yaml", same: false })
      }),
    ),
  )

  it.live("refuses a plain folder and an unknown workspace", () =>
    withApi(true, (_repo, root) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        yield* fs.makeDirectory(`${root}/notes`)
        const workspaces = yield* Workspaces
        yield* workspaces.add({ path: `${root}/notes` })
        const folder: Refused = yield* Effect.flip(
          Effect.flatMap(WorktreePreparation, (it) => it.preview("notes")),
        )
        assert.strictEqual(keyOf(folder.message), "notGit")
        const unknown: Refused = yield* Effect.flip(
          Effect.flatMap(WorktreePreparation, (it) => it.preview("nope")),
        )
        assert.strictEqual(keyOf(unknown.message), "unknown")
      }),
    ),
  )
})

describe("the ports of a worktree", () => {
  it.live("gives each its own slice, past one something answers on, and takes them back", () =>
    withApi(
      true,
      () =>
        Effect.gen(function* () {
          const workspaces = yield* Workspaces
          const notes: Array<string> = []
          const placing = (name: string) =>
            workspaces.place("api", isolated(name), {
              ...BY_ME,
              note: (line) => Effect.sync(() => notes.push(line)).pipe(Effect.as(true)),
            })
          // Two at once: one slice each, the busy one (5100) skipped.
          const [a, b] = yield* Effect.all([placing("abc-1"), placing("abc-2")], {
            concurrency: 2,
          })
          const slices = [
            (yield* preparedAt(a.path))?.ports,
            (yield* preparedAt(b.path))?.ports,
          ].map((ports) => ports?.first)
          assert.sameMembers(slices, [5110, 5120])
          assert.includeMembers(notes, ["ports 5110-5114", "ports 5120-5124"])
          const given = yield* (yield* WorktreePreparation).given(a.path)
          assert.strictEqual(given.env.DAIVE_WORKTREE, "abc-1")
          assert.strictEqual(given.env.DAIVE_PORT, String(slices[0]))
          assert.deepStrictEqual(given.told?.ports, { first: slices[0], count: 5 })
          // Elsewhere, nothing.
          assert.deepStrictEqual(yield* (yield* WorktreePreparation).given("/elsewhere"), {
            env: {},
            told: null,
          })

          // Removed, its slice is free again.
          const first = slices[0] === 5110 ? a : b
          yield* (yield* Worktrees).remove("api", {
            path: first.path,
            branch: first === a ? "abc-1" : "abc-2",
          })
          const c = yield* placing("abc-3")
          assert.strictEqual((yield* preparedAt(c.path))?.ports?.first, 5110)
        }),
      (port) => port === 5102,
    ),
  )

  it.live("gives none when the recipe asks for none", () =>
    withApi(true, () =>
      Effect.gen(function* () {
        const workspaces = yield* Workspaces
        yield* workspaces.update("api", { recipe: { ...DEFAULT_WORKTREE_RECIPE, ports: 0 } })
        const placed = yield* workspaces.place("api", isolated("abc-1"), BY_ME)
        assert.isNull((yield* preparedAt(placed.path))?.ports)
        const given = yield* (yield* WorktreePreparation).given(placed.path)
        assert.deepStrictEqual(given.env, { DAIVE_WORKTREE: "abc-1" })
      }),
    ),
  )
})

describe("a worktree's setup", () => {
  /** A recipe whose setup is `command`, and a placement of `behind` that keeps its log's lines. */
  const withSetup = (command: string, timeoutMinutes = 10): WorktreeRecipe => ({
    ...DEFAULT_WORKTREE_RECIPE,
    setup: { command, timeoutMinutes },
  })
  const logged = (behind: PlaceContext["behind"]) => {
    const notes: Array<string> = []
    const printed: Array<string> = []
    const context: PlaceContext = {
      behind,
      run: "run-1",
      note: (line) => Effect.sync(() => notes.push(line)).pipe(Effect.as(true)),
      print: (chunk) => Effect.sync(() => void printed.push(chunk)),
    }
    return { context, notes, printed }
  }

  it.live("prints into the run's log, and a failure leaves the worktree ready, told", () =>
    withApi(true, () =>
      Effect.gen(function* () {
        const workspaces = yield* Workspaces
        yield* workspaces.update("api", {
          recipe: withSetup('echo "hello $DAIVE_WORKTREE" && exit 3'),
        })
        const log = logged("me")
        const placed = yield* workspaces.place("api", isolated("abc-1"), log.context)
        assert.strictEqual(log.printed.join(""), "hello abc-1\n")
        assert.include(log.notes, 'setup: echo "hello $DAIVE_WORKTREE" && exit 3')
        assert.isTrue(log.notes.some((line) => line.startsWith("setup failed: exit 3 after ")))
        const prepared = yield* preparedAt(placed.path)
        assert.strictEqual(prepared?.state, "ready")
        assert.deepInclude(prepared?.setup, { state: "failed", exitCode: 3, why: null })
        assert.strictEqual(prepared?.run, "run-1")
        // Still there for the work: what was copied was.
        assert.isTrue(yield* has(`${placed.path}/.env.local`))
        const given = yield* (yield* WorktreePreparation).given(placed.path)
        assert.deepStrictEqual(given.told?.setupFailed, {
          command: 'echo "hello $DAIVE_WORKTREE" && exit 3',
          exitCode: 3,
        })
      }),
    ),
  )

  it.live("runs once: a second launch there does not play it again", () =>
    withApi(true, () =>
      Effect.gen(function* () {
        const workspaces = yield* Workspaces
        yield* workspaces.update("api", { recipe: withSetup("echo once >> setup.log") })
        const placed = yield* workspaces.place("api", isolated("abc-1"), BY_ME)
        assert.deepInclude((yield* preparedAt(placed.path))?.setup, {
          state: "done",
          exitCode: 0,
        })
        yield* workspaces.place("api", isolated("abc-1"), BY_ME)
        const fs = yield* FileSystem.FileSystem
        assert.strictEqual(yield* fs.readFileString(`${placed.path}/setup.log`), "once\n")
      }),
    ),
  )

  it.live("is not played on a rule's Branch, which notes it; my launch there plays it", () =>
    withApi(true, (repo) =>
      Effect.gen(function* () {
        yield* pushFeature(repo)
        const workspaces = yield* Workspaces
        yield* workspaces.update("api", { recipe: withSetup("echo ran > setup.log") })
        const rule = logged("rule")
        const placed = yield* workspaces.place(
          "api",
          { _tag: "Branch", branch: "feat/x" },
          rule.context,
        )
        assert.isFalse(yield* has(`${placed.path}/setup.log`))
        assert.deepStrictEqual(rule.printed, [])
        assert.include(rule.notes, "setup not run: this branch is not mine")
        const held = yield* preparedAt(placed.path)
        assert.isTrue(held?.heldBack)
        assert.strictEqual(held?.setup?.state, "notRun")
        assert.strictEqual(keyOf(held?.setup?.why ?? undefined), "setup.notMine")

        // A plugin's Resume plays nothing either.
        yield* workspaces.place(
          "api",
          { _tag: "Branch", branch: "feat/x" },
          { ...BY_ME, behind: "nobody" },
        )
        assert.isFalse(yield* has(`${placed.path}/setup.log`))

        // I open it myself: the setup runs, with the secret it was held back with.
        yield* workspaces.place("api", { _tag: "Branch", branch: "feat/x" }, BY_ME)
        assert.isTrue(yield* has(`${placed.path}/setup.log`))
        const mine = yield* preparedAt(placed.path)
        assert.isFalse(mine?.heldBack)
        assert.deepInclude(mine?.setup, { state: "done", exitCode: 0, why: null })
      }),
    ),
  )

  it.live("is played on my launch, whose run is already placed there as it is prepared", () => {
    // The runs as the run store holds them: each under way in its folder keeps it busy, but the
    // one being placed, which the launcher marks as preparing there before it places it.
    const runs: Array<Pick<Run, "id" | "status" | "placement">> = []
    const busy = (path: string, exceptRun: string | null) =>
      runs.some((run) => runWorksIn(run, path, exceptRun))
    const runOn = (id: string, path: string, status: Run["status"]) => {
      const checkout = { _tag: "Branch", branch: "feat/x" } as const
      runs.push({ id, status, placement: { workspace: "api", checkout, path } })
    }
    return withApi(
      true,
      (repo, root) =>
        Effect.gen(function* () {
          yield* pushFeature(repo)
          const workspaces = yield* Workspaces
          yield* workspaces.update("api", { recipe: withSetup("echo ran > setup.log") })
          const branch = { _tag: "Branch", branch: "feat/x" } as const
          const rule = { ...logged("rule").context, run: "rule-run" }
          const placed = yield* workspaces.place("api", branch, rule)
          assert.isTrue((yield* preparedAt(placed.path))?.heldBack)

          // While the rule's run still works there, my launch leaves its folder as it is.
          runOn("rule-run", placed.path, "running")
          runOn("my-run", placed.path, "preparing")
          yield* workspaces.place("api", branch, { ...BY_ME, run: "my-run" })
          assert.isFalse(yield* has(`${placed.path}/.env.local`))
          assert.isTrue((yield* preparedAt(placed.path))?.heldBack)

          // Someone pushes on the branch, and the rule's run ends: my next launch, already
          // preparing there, brings it up to date and gets what was held back.
          const colleague = yield* cloneOf(root, `${root}/remotes/api.git`, "colleague")
          yield* git(colleague, ["switch", "--quiet", "feat/x"])
          yield* commit(colleague, { "src/y.js": "export const y = 2\n" }, "More of their work")
          yield* git(colleague, ["push", "--quiet", "origin", "feat/x"])
          runs.length = 0
          runOn("rule-run", placed.path, "succeeded")
          runOn("my-next-run", placed.path, "preparing")
          yield* workspaces.place("api", branch, { ...BY_ME, run: "my-next-run" })
          assert.isTrue(yield* has(`${placed.path}/.env.local`))
          assert.isTrue(yield* has(`${placed.path}/setup.log`))
          assert.isTrue(yield* has(`${placed.path}/src/y.js`))
          const mine = yield* preparedAt(placed.path)
          assert.isFalse(mine?.heldBack)
          assert.deepInclude(mine?.setup, { state: "done", exitCode: 0, why: null })
          assert.strictEqual(mine?.run, "my-next-run")
        }),
      undefined,
      busy,
    )
  })

  it.live("holds back a rule's setup alone, with no secret to hold, until I launch there", () =>
    withApi(true, (repo) =>
      Effect.gen(function* () {
        yield* pushFeature(repo)
        const workspaces = yield* Workspaces
        yield* workspaces.update("api", {
          recipe: {
            ...withSetup("echo ran > setup.log"),
            choices: [{ name: ".env.local", take: false }],
          },
        })
        const placed = yield* workspaces.place("api", { _tag: "Branch", branch: "feat/x" }, BY_RULE)
        assert.isTrue((yield* preparedAt(placed.path))?.heldBack)
        yield* workspaces.place("api", { _tag: "Branch", branch: "feat/x" }, BY_ME)
        assert.isTrue(yield* has(`${placed.path}/setup.log`))
      }),
    ),
  )

  it.live("suggests the setup the lockfile of the main checkout asks for", () =>
    withApi(true, (repo) =>
      Effect.gen(function* () {
        const preview = Effect.flatMap(WorktreePreparation, (it) => it.preview("api"))
        assert.isNull((yield* preview).suggestedSetup)
        yield* commit(repo, { "pnpm-lock.yaml": "lockfileVersion: 9\n" }, "Lock")
        assert.strictEqual(
          (yield* preview).suggestedSetup,
          "pnpm install --offline --frozen-lockfile",
        )
      }),
    ),
  )
})
