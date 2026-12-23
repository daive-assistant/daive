import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import { Effect, Exit, FileSystem, Layer, Logger, Schema } from "effect"
import {
  AUTHORED_FOLDER,
  Home,
  isReservedFolder,
  PID_FILE,
  PLUGINS_DATA_FOLDER,
} from "../../../src/server/platform/index.ts"

/** A file of version 2 whose version 1 held a name only. */
const Spec = {
  schema: Schema.Struct({
    version: Schema.Literal(2),
    name: Schema.String,
    count: Schema.Number,
  }),
  version: 2,
  migrations: { 1: (raw: unknown) => ({ ...(raw as object), version: 2, count: 0 }) },
  empty: { version: 2 as const, name: "", count: 0 },
}

const homeAt = (directory: string) => Effect.provide(Home.layerAt(directory))

/** The file of `Spec`, opened in the home given. */
const opened = Effect.gen(function* () {
  return yield* (yield* Home).file("thing.json", Spec)
})

describe("Home.file", () => {
  it.live("gives empty for a missing file, then what was written", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const directory = yield* fs.makeTempDirectoryScoped({ prefix: "daive-home-" })
      yield* Effect.gen(function* () {
        const file = yield* (yield* Home).file("thing.json", Spec)
        assert.deepStrictEqual(yield* file.read, Spec.empty)
        yield* file.write({ version: 2, name: "a", count: 1 })
        const next = yield* file.update((value) => ({ ...value, count: value.count + 1 }))
        assert.strictEqual(next.count, 2)
      }).pipe(homeAt(directory))
      const text = yield* fs.readFileString(`${directory}/thing.json`)
      assert.deepStrictEqual(JSON.parse(text), { version: 2, name: "a", count: 2 })
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )

  it.live("migrates an older version, step by step", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const directory = yield* fs.makeTempDirectoryScoped({ prefix: "daive-home-" })
      yield* fs.writeFileString(
        `${directory}/thing.json`,
        JSON.stringify({ version: 1, name: "old" }),
      )
      const value = yield* Effect.flatMap(opened, (file) => file.read).pipe(homeAt(directory))
      assert.deepStrictEqual(value, { version: 2, name: "old", count: 0 })
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )

  it.live("refuses a file of a newer Daive, and never overwrites it", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const directory = yield* fs.makeTempDirectoryScoped({ prefix: "daive-home-" })
      const newer = JSON.stringify({ version: 3, name: "new" })
      yield* fs.writeFileString(`${directory}/thing.json`, newer)
      const error = yield* Effect.flip(opened.pipe(homeAt(directory)))
      assert.strictEqual(error._tag, "HomeFileTooNew")
      assert.deepStrictEqual([error.found, error.known], [3, 2])
      assert.strictEqual(yield* fs.readFileString(`${directory}/thing.json`), newer)
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )

  it.live("puts an unreadable file aside and goes on with empty", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const directory = yield* fs.makeTempDirectoryScoped({ prefix: "daive-home-" })
      yield* fs.writeFileString(`${directory}/thing.json`, "{ broken")
      const value = yield* Effect.flatMap(opened, (file) => file.read).pipe(homeAt(directory))
      assert.deepStrictEqual(value, Spec.empty)
      const names = yield* fs.readDirectory(directory)
      assert.isTrue(names.some((name) => name.startsWith("thing.json.unreadable-")))
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )

  it.live("never logs what an unreadable file holds: a token stays out of the log", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const directory = yield* fs.makeTempDirectoryScoped({ prefix: "daive-home-" })
      const logged: Array<string> = []
      const collect = Logger.layer([
        Logger.make((options) => void logged.push(JSON.stringify(options.message))),
      ])
      // Not JSON: the parser's message would quote the token.
      yield* fs.writeFileString(`${directory}/thing.json`, '{"value":glpat-AAAABBBBCCCC}')
      yield* Effect.flatMap(opened, (file) => file.read).pipe(
        homeAt(directory),
        Effect.provide(collect),
      )
      // JSON that its schema refuses: the schema's message would quote the value.
      yield* fs.writeFileString(
        `${directory}/other.json`,
        JSON.stringify({ version: 2, name: 42, count: "glpat-DDDDEEEEFFFF" }),
      )
      yield* Effect.gen(function* () {
        yield* (yield* (yield* Home).file("other.json", Spec)).read
      }).pipe(homeAt(directory), Effect.provide(collect))
      assert.isTrue(logged.length >= 2)
      assert.isFalse(logged.some((line) => line.includes("glpat")))
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )

  it.live("stops on a file it cannot read, and leaves it as it is", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const directory = yield* fs.makeTempDirectoryScoped({ prefix: "daive-home-" })
      const held = JSON.stringify({ version: 2, name: "kept", count: 1 })
      yield* fs.writeFileString(`${directory}/thing.json`, held)
      yield* fs.chmod(`${directory}/thing.json`, 0o000)
      const exit = yield* Effect.exit(opened.pipe(homeAt(directory)))
      yield* fs.chmod(`${directory}/thing.json`, 0o600)
      assert.isTrue(Exit.isFailure(exit))
      assert.deepStrictEqual(yield* fs.readDirectory(directory), ["thing.json"])
      assert.strictEqual(yield* fs.readFileString(`${directory}/thing.json`), held)
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )

  it.live("keeps what it holds when the disk fails while it runs, and writes it later", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const directory = yield* fs.makeTempDirectoryScoped({ prefix: "daive-home-" })
      yield* fs.writeFileString(
        `${directory}/thing.json`,
        JSON.stringify({ version: 2, name: "kept", count: 1 }),
      )
      yield* Effect.gen(function* () {
        const file = yield* opened
        // A read that would fail now: what was read on opening is what the file holds.
        yield* fs.chmod(`${directory}/thing.json`, 0o000)
        assert.deepStrictEqual(yield* file.read, { version: 2, name: "kept", count: 1 })
        yield* fs.chmod(`${directory}/thing.json`, 0o600)
        // A write that fails: the value is kept in memory, never lost behind a success.
        yield* fs.chmod(directory, 0o500)
        const next = yield* file.update((value) => ({ ...value, count: 2 }))
        yield* fs.chmod(directory, 0o700)
        assert.strictEqual(next.count, 2)
        assert.deepStrictEqual(yield* file.read, { version: 2, name: "kept", count: 2 })
        assert.strictEqual(JSON.parse(yield* fs.readFileString(`${directory}/thing.json`)).count, 1)
        // The next write tries the disk again, with everything this server knows.
        yield* file.update((value) => ({ ...value, name: "both" }))
      }).pipe(homeAt(directory))
      assert.deepStrictEqual(JSON.parse(yield* fs.readFileString(`${directory}/thing.json`)), {
        version: 2,
        name: "both",
        count: 2,
      })
      assert.isFalse(
        (yield* fs.readDirectory(directory)).some((name) => name.includes("unreadable")),
      )
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )

  it.live("writes a file with a mode as that mode, and narrows a wider one on open", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const directory = yield* fs.makeTempDirectoryScoped({ prefix: "daive-home-" })
      const secret = { ...Spec, mode: 0o600 }
      yield* fs.writeFileString(`${directory}/secret.json`, JSON.stringify(Spec.empty))
      yield* fs.chmod(`${directory}/secret.json`, 0o644)
      yield* Effect.gen(function* () {
        const file = yield* (yield* Home).file("secret.json", secret)
        assert.strictEqual((yield* fs.stat(file.path)).mode & 0o777, 0o600)
        yield* file.write({ version: 2, name: "s", count: 1 })
        assert.strictEqual((yield* fs.stat(file.path)).mode & 0o777, 0o600)
      }).pipe(homeAt(directory))
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )
})

describe("Home.layerAt", () => {
  it.live("keeps every file and folder under its one directory, a plugin's under data/<id>", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const directory = yield* fs.makeTempDirectoryScoped({ prefix: "daive-home-" })
      yield* Effect.gen(function* () {
        const home = yield* Home
        assert.strictEqual(home.directory, directory)
        const kept = yield* home.file("sessions.json", Spec)
        yield* kept.write({ version: 2, name: "kept", count: 1 })
        assert.strictEqual(kept.path, `${directory}/sessions.json`)
        assert.strictEqual(yield* home.folder("runs"), `${directory}/runs`)
        assert.strictEqual(yield* home.dataOf("todo"), `${directory}/${PLUGINS_DATA_FOLDER}/todo`)
        // One name is one file: opened again, it is the same.
        assert.strictEqual(yield* home.file("sessions.json", Spec), kept)
      }).pipe(homeAt(directory))
      assert.deepStrictEqual((yield* fs.readDirectory(directory)).toSorted(), [
        PLUGINS_DATA_FOLDER,
        "runs",
        "sessions.json",
      ])

      // A later run reads it, removes it, and removing it again is nothing.
      yield* Effect.gen(function* () {
        const home = yield* Home
        assert.strictEqual((yield* (yield* home.file("sessions.json", Spec)).read).count, 1)
        yield* home.remove("sessions.json")
        yield* home.remove("sessions.json")
        // Forgotten: opened again, it starts from empty.
        assert.deepStrictEqual(yield* (yield* home.file("sessions.json", Spec)).read, Spec.empty)
      }).pipe(homeAt(directory))
      assert.isFalse(yield* fs.exists(`${directory}/sessions.json`))
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )
})

/** The folder of what the person writes with the plugin `id`, in the home given. */
const authoredOf = (id: string) =>
  Effect.gen(function* () {
    return yield* (yield* Home).authoredOf(id)
  })

describe("Home.authoredOf", () => {
  it.live(
    "is <project>/<id> when given the project, <home>/authored/<id> without, never made",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const directory = yield* fs.makeTempDirectoryScoped({ prefix: "daive-home-" })
        const project = yield* fs.makeTempDirectoryScoped({ prefix: "daive-project-" })
        const inHome = yield* authoredOf("agents").pipe(homeAt(directory))
        assert.strictEqual(inHome, `${directory}/${AUTHORED_FOLDER}/agents`)
        const inProject = yield* authoredOf("agents").pipe(
          Effect.provide(Home.layerAt(directory, { authored: project })),
        )
        assert.strictEqual(inProject, `${project}/agents`)
        // Made by the plugin when it writes there: a plugin that writes nothing leaves no folder.
        assert.isFalse(yield* fs.exists(inHome))
        assert.isFalse(yield* fs.exists(inProject))
        assert.deepStrictEqual(yield* fs.readDirectory(project), [])
      }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )

  it.live("refuses an id that is a folder a project keeps for itself, wherever it would go", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const directory = yield* fs.makeTempDirectoryScoped({ prefix: "daive-home-" })
      for (const authored of [undefined, directory]) {
        const layer = Home.layerAt(directory, authored === undefined ? {} : { authored })
        for (const id of [
          "node_modules",
          "plugins",
          "fixtures",
          "src",
          "schemas",
          "variables",
          "events",
          ".git",
          ".daive",
        ]) {
          const refused = yield* Effect.flip(authoredOf(id).pipe(Effect.provide(layer)))
          assert.strictEqual(refused._tag, "AuthoredFolderReserved", id)
          assert.strictEqual(refused.pluginId, id)
        }
      }
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )
})

describe("isReservedFolder", () => {
  it("refuses the reserved folders, a dot folder and what is no single folder", () => {
    for (const id of [
      "node_modules",
      "plugins",
      "fixtures",
      "src",
      "schemas",
      "variables",
      "events",
      ".",
      "..",
      ".git",
      "",
      "a/b",
    ]) {
      assert.isTrue(isReservedFolder(id), id)
    }
    for (const id of ["agents", "gitlab", "sources", "plugin", "fixture"]) {
      assert.isFalse(isReservedFolder(id), id)
    }
  })
})

describe("Home.exclusive", () => {
  it.live("holds the home while it runs, and lets it go after", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const directory = yield* fs.makeTempDirectoryScoped({ prefix: "daive-home-" })
      yield* Effect.gen(function* () {
        const holder = yield* fs.readFileString(`${directory}/${PID_FILE}`)
        assert.strictEqual(holder, String(process.pid))
      }).pipe(Effect.provide(Home.exclusive(directory)))
      assert.isFalse(yield* fs.exists(`${directory}/${PID_FILE}`))
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )

  it.live("stops when another running process holds it", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const directory = yield* fs.makeTempDirectoryScoped({ prefix: "daive-home-" })
      // The parent of the test runner runs, and is not this process.
      yield* fs.writeFileString(`${directory}/${PID_FILE}`, String(process.ppid))
      const exit = yield* Layer.build(Home.exclusive(directory)).pipe(Effect.scoped, Effect.exit)
      assert.isTrue(exit._tag === "Failure")
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )
})
