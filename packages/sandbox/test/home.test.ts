import { join } from "node:path"
import { PROJECT_CONFIG_FILE } from "@daive/core/composition"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import { Effect, Exit, FileSystem } from "effect"
import {
  checkHome,
  NO_PROJECT,
  projectsAround,
  refusalOf,
  refusalOfState,
  resolveHome,
} from "../src/home.ts"

/** A made-up person: a home folder with a Daive and a Claude Code of their own, in a temporary folder. */
const person = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem
  const root = yield* fs.realPath(yield* fs.makeTempDirectoryScoped({ prefix: "daive-person-" }))
  const userHome = join(root, "home")
  yield* fs.makeDirectory(join(userHome, ".daive", "data"), { recursive: true })
  yield* fs.makeDirectory(join(userHome, ".claude", "projects"), { recursive: true })
  yield* fs.makeDirectory(join(root, "elsewhere"), { recursive: true })
  return { root, userHome, guarded: { userHome } }
})

const refusedOf = (path: string, userHome: string) =>
  Effect.gen(function* () {
    const exit = yield* Effect.exit(checkHome(path, { userHome }))
    if (Exit.isSuccess(exit)) return null
    const [error] = exit.cause.reasons.flatMap((reason) =>
      reason._tag === "Fail" ? [reason.error] : [],
    )
    return error?.reason ?? "died"
  })

describe("refusalOf", () => {
  const real = { home: "/u/ada", daive: "/u/ada/.daive", claude: "/u/ada/.claude" }

  it("refuses the person's home, their Daive, their Claude Code, what lies inside and what holds them", () => {
    assert.strictEqual(
      refusalOf("/u/ada", real, NO_PROJECT),
      "it is the home folder of the person.",
    )
    assert.strictEqual(
      refusalOf("/u/ada/.daive", real, NO_PROJECT),
      "it is or lies inside ~/.daive.",
    )
    assert.strictEqual(
      refusalOf("/u/ada/.daive/x/y", real, NO_PROJECT),
      "it is or lies inside ~/.daive.",
    )
    assert.strictEqual(
      refusalOf("/u/ada/.claude", real, NO_PROJECT),
      "it is or lies inside ~/.claude.",
    )
    assert.strictEqual(
      refusalOf("/u/ada/.claude/projects", real, NO_PROJECT),
      "it is or lies inside ~/.claude.",
    )
    assert.strictEqual(refusalOf("/u", real, NO_PROJECT), "it holds ~/.daive.")
    assert.strictEqual(refusalOf("/", real, NO_PROJECT), "it holds ~/.daive.")
  })

  it("takes any other folder, a name that only starts like theirs included", () => {
    assert.isNull(refusalOf("/u/ada/sandboxes/one", real, NO_PROJECT))
    assert.isNull(refusalOf("/u/ada/.daive-sandbox", real, NO_PROJECT))
    assert.isNull(refusalOf("/u/ada/.claude2", real, NO_PROJECT))
    assert.isNull(refusalOf("/tmp/daive-sandbox-1", real, NO_PROJECT))
  })
})

describe("refusalOf, around a Daive project", () => {
  const real = { home: "/u/ada", daive: "/u/ada/.daive", claude: "/u/ada/.claude" }

  it("refuses a project's folder, what lies inside it and what holds one", () => {
    assert.strictEqual(
      refusalOf("/u/ada/work/mine", real, { around: "/u/ada/work/mine", inside: null }),
      "it is a Daive project (it holds a daive.config.ts).",
    )
    assert.strictEqual(
      refusalOf("/u/ada/work/mine/.daive", real, { around: "/u/ada/work/mine", inside: null }),
      "it lies inside the Daive project /u/ada/work/mine.",
    )
    assert.strictEqual(
      refusalOf("/u/ada/work", real, { around: null, inside: "/u/ada/work/mine" }),
      "it holds the Daive project /u/ada/work/mine.",
    )
  })

  it("says the person's own folders first", () => {
    assert.strictEqual(
      refusalOf("/u/ada", real, { around: "/u/ada", inside: null }),
      "it is the home folder of the person.",
    )
    assert.strictEqual(
      refusalOf("/u/ada/.daive/x", real, { around: "/u/ada/.daive", inside: null }),
      "it is or lies inside ~/.daive.",
    )
    assert.strictEqual(
      refusalOf("/u", real, { around: null, inside: "/u/ada/work/mine" }),
      "it holds ~/.daive.",
    )
  })
})

/** A made-up project in `folder`: all a sandbox needs to see to keep away. */
const projectAt = (folder: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    yield* fs.makeDirectory(folder, { recursive: true })
    yield* fs.writeFileString(join(folder, PROJECT_CONFIG_FILE), "export default {}\n")
  })

describe("projectsAround", () => {
  it.live(
    "finds the project a folder is, the one it lies inside, and the nearest one it holds",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const { root } = yield* person
        const project = join(root, "work", "mine")
        yield* projectAt(project)
        yield* projectAt(join(root, "work", "deep", "er", "other"))
        yield* fs.makeDirectory(join(project, ".daive", "data"), { recursive: true })

        assert.deepStrictEqual(yield* projectsAround(project), { around: project, inside: null })
        assert.deepStrictEqual(yield* projectsAround(join(project, ".daive")), {
          around: project,
          inside: null,
        })
        // Inside, even where nothing exists yet.
        assert.deepStrictEqual(yield* projectsAround(join(project, "new", "deep")), {
          around: project,
          inside: null,
        })
        // The nearest of the two it holds.
        assert.deepStrictEqual(yield* projectsAround(join(root, "work")), {
          around: null,
          inside: project,
        })
        assert.deepStrictEqual(yield* projectsAround(join(root, "work", "deep")), {
          around: null,
          inside: join(root, "work", "deep", "er", "other"),
        })
        assert.deepStrictEqual(yield* projectsAround(join(root, "elsewhere")), NO_PROJECT)
        assert.deepStrictEqual(yield* projectsAround(join(root, "not", "there")), NO_PROJECT)
      }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )

  it.live("enters neither a package's files, git's folder, nor where a link leads", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const { root } = yield* person
      const folder = join(root, "elsewhere")
      // A template a package ships, an object of git that has the name, a project reached by a link.
      yield* projectAt(join(folder, "repos", "app", "node_modules", "create-daive", "template"))
      yield* projectAt(join(folder, "repos", "app", ".git", "odd"))
      yield* projectAt(join(root, "work", "mine"))
      yield* fs.symlink(join(root, "work"), join(folder, "to-work"))
      assert.deepStrictEqual(yield* projectsAround(folder), NO_PROJECT)
      // A file of that name in a folder of its own is a project all the same.
      yield* projectAt(join(folder, "repos", "app", "examples", "daive"))
      assert.deepStrictEqual(yield* projectsAround(folder), {
        around: null,
        inside: join(folder, "repos", "app", "examples", "daive"),
      })
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )
})

describe("checkHome", () => {
  it.live(
    "refuses a Daive project, what lies inside it and what holds one, by its path or through a link",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const { root, userHome } = yield* person
        const project = join(root, "work", "mine")
        yield* projectAt(project)
        const refused = (path: string) => refusedOf(path, userHome)

        assert.strictEqual(
          yield* refused(project),
          "it is a Daive project (it holds a daive.config.ts).",
        )
        // The project's own state: the home of the real app, never a sandbox's.
        assert.strictEqual(
          yield* refused(join(project, ".daive")),
          `it lies inside the Daive project ${project}.`,
        )
        assert.strictEqual(
          yield* refused(join(project, "sandboxes", "new")),
          `it lies inside the Daive project ${project}.`,
        )
        assert.strictEqual(
          yield* refused(join(root, "work")),
          `it holds the Daive project ${project}.`,
        )
        // The state of a project that ran, reached through a link.
        yield* fs.makeDirectory(join(project, ".daive"))
        yield* fs.symlink(join(project, ".daive"), join(root, "to-state"))
        assert.strictEqual(
          yield* refused(join(root, "to-state")),
          `it lies inside the Daive project ${project}.`,
        )
        assert.strictEqual(
          yield* refused(join(root, "to-state", "new")),
          `it lies inside the Daive project ${project}.`,
        )
        // A folder beside the project is none of it.
        assert.strictEqual(
          yield* checkHome(join(root, "work", "sandbox"), { userHome }),
          join(root, "work", "sandbox"),
        )
        // Nothing was made or removed on the way.
        assert.deepStrictEqual((yield* fs.readDirectory(project)).toSorted(), [
          ".daive",
          PROJECT_CONFIG_FILE,
        ])
        assert.deepStrictEqual(yield* fs.readDirectory(join(project, ".daive")), [])
      }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )

  it.live("refuses every folder of the person, by its path or through a link", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const { root, userHome } = yield* person
      const refused = (path: string) => refusedOf(path, userHome)

      assert.strictEqual(yield* refused(userHome), "it is the home folder of the person.")
      assert.strictEqual(yield* refused(join(userHome, ".daive")), "it is or lies inside ~/.daive.")
      // Inside, even where nothing exists yet.
      assert.strictEqual(
        yield* refused(join(userHome, ".daive", "new", "deep")),
        "it is or lies inside ~/.daive.",
      )
      assert.strictEqual(
        yield* refused(join(userHome, ".claude")),
        "it is or lies inside ~/.claude.",
      )
      assert.strictEqual(
        yield* refused(join(userHome, ".claude", "projects")),
        "it is or lies inside ~/.claude.",
      )
      // A folder that holds them.
      assert.strictEqual(yield* refused(root), "it holds ~/.daive.")
      // A path that reaches them through `..`.
      assert.strictEqual(
        yield* refused(join(root, "elsewhere", "..", "home", ".claude")),
        "it is or lies inside ~/.claude.",
      )

      // A link to their Daive, a link into their Claude Code, a new folder under such a link.
      yield* fs.symlink(join(userHome, ".daive"), join(root, "to-daive"))
      yield* fs.symlink(join(userHome, ".claude", "projects"), join(root, "to-claude"))
      yield* fs.symlink(userHome, join(root, "to-home"))
      assert.strictEqual(yield* refused(join(root, "to-daive")), "it is or lies inside ~/.daive.")
      assert.strictEqual(yield* refused(join(root, "to-claude")), "it is or lies inside ~/.claude.")
      assert.strictEqual(
        yield* refused(join(root, "to-claude", "new")),
        "it is or lies inside ~/.claude.",
      )
      assert.strictEqual(
        yield* refused(join(root, "to-home")),
        "it is the home folder of the person.",
      )
      assert.strictEqual(
        yield* refused(join(root, "to-home", ".claude")),
        "it is or lies inside ~/.claude.",
      )
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )

  it.live("follows the person's own folders where their links lead", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const { root, userHome } = yield* person
      // Their Daive kept somewhere else, `~/.daive` only a link to it.
      const kept = join(root, "elsewhere", "daive-data")
      yield* fs.makeDirectory(kept)
      yield* fs.remove(join(userHome, ".daive"), { recursive: true })
      yield* fs.symlink(kept, join(userHome, ".daive"))
      assert.strictEqual(yield* refusedOf(kept, userHome), "it is or lies inside ~/.daive.")
      assert.strictEqual(
        yield* refusedOf(join(kept, "x"), userHome),
        "it is or lies inside ~/.daive.",
      )
      assert.strictEqual(yield* refusedOf(join(root, "elsewhere"), userHome), "it holds ~/.daive.")
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )

  it.live("takes a folder of its own and gives its real path", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const { root, userHome } = yield* person
      yield* fs.symlink(join(root, "elsewhere"), join(root, "link"))
      assert.strictEqual(
        yield* checkHome(join(root, "link", "sandbox"), { userHome }),
        join(root, "elsewhere", "sandbox"),
      )
      assert.strictEqual(
        yield* checkHome(join(userHome, "sandboxes", "one"), { userHome }),
        join(userHome, "sandboxes", "one"),
      )
      assert.strictEqual(
        yield* checkHome(join(userHome, ".daive-sandbox"), { userHome }),
        join(userHome, ".daive-sandbox"),
      )
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )
})

describe("resolveHome", () => {
  it.live("makes the given folder, and refuses one of the person's", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const { root, userHome, guarded } = yield* person
      const home = yield* resolveHome({ given: join(root, "sandbox", "a"), keep: false }, guarded)
      assert.deepStrictEqual(home, { directory: join(root, "sandbox", "a"), temporary: false })
      assert.isTrue(yield* fs.exists(home.directory))

      const exit = yield* Effect.exit(
        resolveHome({ given: join(userHome, ".claude", "sandbox"), keep: false }, guarded),
      )
      assert.isTrue(Exit.isFailure(exit))
      assert.isFalse(yield* fs.exists(join(userHome, ".claude", "sandbox")))

      // Nor a folder of a project: its state is not made for a sandbox to seed.
      yield* projectAt(join(root, "work", "mine"))
      const inProject = yield* Effect.exit(
        resolveHome({ given: join(root, "work", "mine", ".daive"), keep: false }, guarded),
      )
      assert.isTrue(Exit.isFailure(inProject))
      assert.isFalse(yield* fs.exists(join(root, "work", "mine", ".daive")))
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )

  it.live("makes a temporary folder, gone with the sandbox unless kept", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const { guarded } = yield* person
      const gone = yield* resolveHome({ given: null, keep: false }, guarded).pipe(Effect.scoped)
      assert.isTrue(gone.temporary)
      assert.isFalse(yield* fs.exists(gone.directory))

      const kept = yield* resolveHome({ given: null, keep: true }, guarded).pipe(Effect.scoped)
      assert.isTrue(yield* fs.exists(kept.directory))
      yield* fs.remove(kept.directory, { recursive: true })
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )
})

describe("a home that only looks like another folder", () => {
  it("is refused when its name only starts with two dots inside the person's folders", () => {
    const real = { home: "/u/ada", daive: "/u/ada/.daive", claude: "/u/ada/.claude" }
    assert.strictEqual(
      refusalOf("/u/ada/.daive/..x", real, NO_PROJECT),
      "it is or lies inside ~/.daive.",
    )
    assert.strictEqual(
      refusalOf("/u/ada/.claude/..cache/y", real, NO_PROJECT),
      "it is or lies inside ~/.claude.",
    )
  })

  it.effect.skipIf(process.platform !== "darwin" && process.platform !== "win32")(
    "is refused when it names the person's folders in another case",
    () =>
      Effect.gen(function* () {
        const { userHome } = yield* person
        assert.strictEqual(
          yield* refusedOf(join(userHome, ".DAIVE"), userHome),
          "it is or lies inside ~/.daive.",
        )
        assert.strictEqual(
          yield* refusedOf(join(userHome, ".Claude", "x"), userHome),
          "it is or lies inside ~/.claude.",
        )
      }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )
})

describe("refusalOfState", () => {
  it.effect("refuses the state of a Daive that is no sandbox's, and takes a sandbox's", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const { root } = yield* person
      const real = join(root, "real")
      yield* fs.makeDirectory(join(real, "data"), { recursive: true })
      assert.strictEqual(
        yield* refusalOfState(real),
        "it holds the state of a Daive that is not a sandbox.",
      )
      yield* fs.writeFileString(join(real, "sandbox.json"), "{}")
      assert.isNull(yield* refusalOfState(real))
      assert.isNull(yield* refusalOfState(join(root, "elsewhere")))
      // A stopped Daive whose plugins keep no data still has its own files.
      for (const name of ["sessions.json", "workspaces.json", "settings.json", "secrets.json"]) {
        const stopped = join(root, `stopped-${name}`)
        yield* fs.makeDirectory(stopped, { recursive: true })
        yield* fs.writeFileString(join(stopped, name), "{}")
        assert.strictEqual(
          yield* refusalOfState(stopped),
          "it holds the state of a Daive that is not a sandbox.",
          name,
        )
      }
      // Nor what its store, its events and its notifications keep.
      for (const name of ["store", "events"]) {
        const kept = join(root, `kept-${name}`)
        yield* fs.makeDirectory(join(kept, name), { recursive: true })
        assert.strictEqual(
          yield* refusalOfState(kept),
          "it holds the state of a Daive that is not a sandbox.",
          name,
        )
      }
      const told = join(root, "told")
      yield* fs.makeDirectory(told, { recursive: true })
      yield* fs.writeFileString(join(told, "notifications.json"), "{}")
      assert.strictEqual(
        yield* refusalOfState(told),
        "it holds the state of a Daive that is not a sandbox.",
      )
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )
})
