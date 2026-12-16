import { join } from "node:path"
import { ChildEnv } from "@daive/sdk/server"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it, vi } from "@effect/vitest"
import { Effect, Exit, FileSystem } from "effect"
import { ChildProcess, ChildProcessSpawner } from "effect/process"
import {
  ChildEnvIsolated,
  checkNotSandboxHome,
  checkStateIgnored,
  checkStateRoot,
  committedRefusal,
  SANDBOX_MARKER_FILE,
  stateInGit,
} from "../../../src/server/platform/index.ts"

// Real git on real repositories: slower than the default when the machine is busy.
vi.setConfig({ testTimeout: 60_000 })

/** Runs git in `cwd`, as the tests' isolated environment lets it. */
const git = (cwd: string, args: ReadonlyArray<string>) =>
  Effect.gen(function* () {
    const childEnv = yield* ChildEnv
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
    const handle = yield* spawner.spawn(
      ChildProcess.make("git", [...args], { cwd, env: childEnv.forGit, extendEnv: false }),
    )
    assert.strictEqual(Number(yield* handle.exitCode), 0, `git ${args.join(" ")}`)
  }).pipe(Effect.scoped)

/** Runs `test` in a fresh folder (its real path), with real git and an environment of its own. */
const inFolder = <A, E>(
  test: (
    root: string,
  ) => Effect.Effect<
    A,
    E,
    ChildEnv | ChildProcessSpawner.ChildProcessSpawner | FileSystem.FileSystem
  >,
) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const root = yield* fs.realPath(yield* fs.makeTempDirectoryScoped({ prefix: "daive-state-" }))
    return yield* test(root).pipe(Effect.provide(ChildEnvIsolated(join(root, "env"))))
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer))

/** A project in a git repository of its own: `<root>/<name>`. */
const projectIn = (root: string, name: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const project = join(root, name)
    yield* fs.makeDirectory(project, { recursive: true })
    yield* git(project, ["init", "--quiet", "--initial-branch=main"])
    return project
  })

/** Why `state` is refused for `project`, `null` when it is not. */
const refusedOf = (project: string, state: string) =>
  Effect.gen(function* () {
    const exit = yield* Effect.exit(checkStateIgnored(project, state))
    if (Exit.isSuccess(exit)) return null
    const [error] = exit.cause.reasons.flatMap((reason) =>
      reason._tag === "Fail" ? [reason.error] : [],
    )
    return error?.reason ?? "died"
  })

describe("committedRefusal", () => {
  const facts = { inside: true, workTree: true, ignored: false }

  it("refuses a state root inside a project git follows, which git does not ignore", () => {
    assert.match(
      committedRefusal("/work/mine", facts) ?? "",
      /^it lies inside the project \/work\/mine, which git follows, and git does not ignore it: the vault/,
    )
    // Git that did not say is no leave to go on.
    assert.match(
      committedRefusal("/work/mine", { ...facts, ignored: null }) ?? "",
      /git did not say whether it ignores it/,
    )
  })

  it("lets one git ignores, one outside the project, and one of a project git does not follow", () => {
    assert.isNull(committedRefusal("/work/mine", { ...facts, ignored: true }))
    assert.isNull(committedRefusal("/work/mine", { ...facts, inside: false }))
    assert.isNull(committedRefusal("/work/mine", { ...facts, workTree: false, ignored: null }))
  })
})

describe("checkStateIgnored", () => {
  it.live("refuses the project's own state folder until git ignores it", () =>
    inFolder((root) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const project = yield* projectIn(root, "mine")
        const state = join(project, ".daive")

        // Before the folder exists: nothing is made on the way.
        assert.match((yield* refusedOf(project, state)) ?? "", /git does not ignore it/)
        assert.isFalse(yield* fs.exists(state))
        yield* fs.makeDirectory(join(state, "data"), { recursive: true })
        assert.match((yield* refusedOf(project, state)) ?? "", /git does not ignore it/)
        // The project's folder itself, and a folder deeper in it.
        assert.match((yield* refusedOf(project, project)) ?? "", /git does not ignore it/)
        assert.match(
          (yield* refusedOf(project, join(project, "var", "state"))) ?? "",
          /git does not ignore it/,
        )

        yield* fs.writeFileString(join(project, ".gitignore"), ".daive/\n")
        assert.isNull(yield* refusedOf(project, state))
        // What the line ignores, and nothing else.
        assert.match(
          (yield* refusedOf(project, join(project, "var", "state"))) ?? "",
          /git does not ignore it/,
        )
      }),
    ),
  )

  it.live("takes the word of git wherever it is said, before the folder exists too", () =>
    inFolder((root) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        // A project in a folder of a larger repository, ignored from its root.
        const repository = yield* projectIn(root, "repository")
        const project = join(repository, "examples", "hello")
        yield* fs.makeDirectory(project, { recursive: true })
        assert.match(
          (yield* refusedOf(project, join(project, ".daive"))) ?? "",
          /git does not ignore it/,
        )
        yield* fs.writeFileString(join(repository, ".gitignore"), ".daive/\n")
        assert.isNull(yield* refusedOf(project, join(project, ".daive")))

        // Ignored for this clone only.
        const other = yield* projectIn(root, "other")
        yield* fs.writeFileString(join(other, ".git", "info", "exclude"), "/state/\n")
        assert.isNull(yield* refusedOf(other, join(other, "state")))
        assert.deepStrictEqual(yield* stateInGit(other, join(other, "state")), {
          inside: true,
          workTree: true,
          ignored: true,
        })
      }),
    ),
  )

  it.live("judges by where the folders really are", () =>
    inFolder((root) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const project = yield* projectIn(root, "mine")
        yield* fs.makeDirectory(join(project, ".daive"))
        // A home named from outside that a link leads into the project.
        yield* fs.symlink(join(project, ".daive"), join(root, "to-state"))
        assert.match(
          (yield* refusedOf(project, join(root, "to-state"))) ?? "",
          /git does not ignore it/,
        )
        // A project named through a link.
        yield* fs.symlink(project, join(root, "to-project"))
        assert.match(
          (yield* refusedOf(join(root, "to-project"), join(project, ".daive"))) ?? "",
          /git does not ignore it/,
        )
      }),
    ),
  )

  it.live("lets a state root outside the project be, whatever git says of it there", () =>
    inFolder((root) =>
      Effect.gen(function* () {
        const project = yield* projectIn(root, "mine")
        // A home in another repository that does not ignore it: a person whose home folder is a
        // git work tree still starts.
        const elsewhere = yield* projectIn(root, "home")
        assert.isNull(yield* refusedOf(project, join(elsewhere, ".daive")))
        assert.isNull(yield* refusedOf(project, join(root, "nowhere", "yet")))
        // A name that only starts like the project's.
        assert.isNull(yield* refusedOf(project, join(root, "mine-state")))
      }),
    ),
  )

  it.live("lets the state of a project git does not follow be", () =>
    inFolder((root) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const project = join(root, "plain")
        yield* fs.makeDirectory(project)
        assert.isNull(yield* refusedOf(project, join(project, ".daive")))
        assert.deepStrictEqual(yield* stateInGit(project, join(project, ".daive")), {
          inside: true,
          workTree: false,
          ignored: null,
        })
        // A project that is not there holds nothing to commit.
        assert.isNull(yield* refusedOf(join(root, "gone"), join(root, "gone", ".daive")))
      }),
    ),
  )
})

describe("checkNotSandboxHome", () => {
  it.live("refuses a home a sandbox seeded, and takes any other", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "daive-state-" })
      const refused = (state: string) =>
        Effect.gen(function* () {
          const exit = yield* Effect.exit(checkNotSandboxHome(state))
          if (Exit.isSuccess(exit)) return null
          const [error] = exit.cause.reasons.flatMap((reason) =>
            reason._tag === "Fail" ? [reason.error] : [],
          )
          return error?.message ?? "died"
        })

      const seeded = join(root, "sandbox")
      yield* fs.makeDirectory(seeded)
      yield* fs.writeFileString(join(seeded, SANDBOX_MARKER_FILE), `{"version":2}\n`)
      assert.strictEqual(
        yield* refused(seeded),
        `Daive will not keep its state in ${seeded}: it holds sandbox.json: it is the home of a sandbox, with a made-up world. Give Daive a home of its own (--home, DAIVE_HOME).`,
      )
      // The file is left as it is.
      assert.strictEqual(
        yield* fs.readFileString(join(seeded, SANDBOX_MARKER_FILE)),
        `{"version":2}\n`,
      )

      const own = join(root, "home")
      yield* fs.makeDirectory(join(own, "data"), { recursive: true })
      yield* fs.writeFileString(join(own, "sessions.json"), "{}\n")
      assert.isNull(yield* refused(own))
      assert.isNull(yield* refused(join(root, "not", "there")))
      assert.isFalse(yield* fs.exists(join(root, "not")))
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )
})

describe("checkStateRoot", () => {
  /** Why the real entry point would not start on `state`, `null` when it would. */
  const refusedOf = (project: string, state: string) =>
    Effect.gen(function* () {
      const exit = yield* Effect.exit(checkStateRoot(project, state))
      if (Exit.isSuccess(exit)) return null
      const [error] = exit.cause.reasons.flatMap((reason) =>
        reason._tag === "Fail" ? [reason.error] : [],
      )
      return error?.message ?? "died"
    })

  it.live("refuses a sandbox's home and a state git would commit, and makes nothing", () =>
    inFolder((root) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const project = yield* projectIn(root, "mine")
        const state = join(project, ".daive")

        // The project's own state folder, which git follows: refused, with its own environment
        // for git (none is given here), and nothing made.
        assert.match((yield* refusedOf(project, state)) ?? "", /git does not ignore it/)
        assert.isFalse(yield* fs.exists(state))

        yield* fs.writeFileString(join(project, ".gitignore"), ".daive/\n")
        assert.isNull(yield* refusedOf(project, state))
        assert.isFalse(yield* fs.exists(state))

        // A sandbox's home is refused first, ignored by git or not.
        yield* fs.makeDirectory(state)
        yield* fs.writeFileString(join(state, SANDBOX_MARKER_FILE), `{"version":2}\n`)
        assert.match((yield* refusedOf(project, state)) ?? "", /it is the home of a sandbox/)

        // A home outside the project is no one's to judge.
        assert.isNull(yield* refusedOf(project, join(root, "elsewhere")))
      }),
    ),
  )
})
