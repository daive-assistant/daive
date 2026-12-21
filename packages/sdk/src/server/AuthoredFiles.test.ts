import { assert, describe, it } from "@effect/vitest"
import { Effect, Exit, FileSystem, Layer, Option, Path, Schema, type Scope, Stream } from "effect"
import { type AuthoredFiles, type AuthoredFolder, makeAuthoredFiles } from "./AuthoredFiles.ts"
import { memoryFileSystem, memoryFilesLayer } from "./fixtures/memoryFiles.ts"
import { PluginContext } from "./index.ts"

const Thing = Schema.Struct({ version: Schema.Literal(1), name: Schema.String })
type Thing = typeof Thing.Type

const thing = (name: string): Thing => ({ version: 1, name })

/**
 * The files of a plugin whose authored folder is `<project>/linear`, which is not there yet, on a
 * temporary folder: `body` gets the files of its `things` folder and where it is.
 */
const withFiles = <A, E>(
  body: (
    files: AuthoredFiles<Thing>,
    folder: string,
  ) => Effect.Effect<A, E, FileSystem.FileSystem | Scope.Scope>,
  disk: Layer.Layer<FileSystem.FileSystem | Path.Path> = memoryFilesLayer,
) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const root = "/project"
    yield* fs.makeDirectory(root)
    const authoredDirectory = `${root}/linear`
    const context = {
      authoredDirectory,
      dataDirectory: `${root}/.daive/linear`,
      directory: root,
    } as unknown as PluginContext["Service"]
    const files = yield* makeAuthoredFiles({ folder: "things", schema: Thing, version: 1 }).pipe(
      Effect.provide(Layer.succeed(PluginContext, context)),
    )
    return yield* body(files, `${authoredDirectory}/things`)
  }).pipe(Effect.provide(disk))

/**
 * A disk where another program writes `late.json` in the folder the moment its watcher is asked
 * for, before it watches: after the folder was read, before a change can be told.
 */
const lateDisk = Layer.mergeAll(
  Layer.sync(FileSystem.FileSystem, () => {
    const disk = memoryFileSystem()
    const written = new Set<string>()
    return {
      ...disk,
      watch: (path, options) =>
        Stream.unwrap(
          Effect.gen(function* () {
            if (!written.has(path)) {
              written.add(path)
              yield* disk.writeFileString(`${path}/late.json`, '{ "version": 1, "name": "Late" }')
            }
            return disk.watch(path, options)
          }).pipe(Effect.orDie),
        ),
    } satisfies FileSystem.FileSystem
  }),
  Path.layer,
)

/** The first state of the folder that `holds` is true of, within five seconds. */
const until = (files: AuthoredFiles<Thing>, holds: (folder: AuthoredFolder<Thing>) => boolean) =>
  files.changes.pipe(
    Stream.filter(holds),
    Stream.runHead,
    Effect.timeout("5 seconds"),
    Effect.map(Option.getOrThrow),
  )

const ids = (folder: AuthoredFolder<Thing>) => folder.files.map((one) => one.id)

describe("makeAuthoredFiles", () => {
  it.live("writes nothing, and makes no folder, until the first write", () =>
    withFiles((files, folder) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        assert.strictEqual(files.folder, folder)
        assert.deepStrictEqual(yield* files.current, { files: [], unreadable: [] })
        assert.isFalse(yield* fs.exists(`${folder}/..`))
        const written = yield* files.write("first", thing("First"))
        assert.isTrue(yield* fs.exists(folder))
        assert.strictEqual(written.file, `${folder}/first.json`)
        assert.strictEqual(
          yield* fs.readFileString(`${folder}/first.json`),
          '{\n  "version": 1,\n  "name": "First"\n}\n',
        )
        // Nothing else: no hidden file left behind by the atomic write.
        assert.deepStrictEqual(yield* fs.readDirectory(folder), ["first.json"])
        assert.deepStrictEqual(ids(files.peek()), ["first"])
      }),
    ),
  )

  it.live(
    "reads two files added by hand to a folder that was not there, and sees them change",
    () =>
      withFiles((files, folder) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem
          assert.deepStrictEqual(ids(files.peek()), [])
          yield* fs.makeDirectory(folder, { recursive: true })
          yield* fs.writeFileString(`${folder}/b.json`, '{ "version": 1, "name": "B" }')
          yield* fs.writeFileString(`${folder}/a.json`, '{ "version": 1, "name": "A" }')
          const both = yield* until(files, (state) => state.files.length === 2)
          assert.deepStrictEqual(ids(both), ["a", "b"])
          assert.deepStrictEqual(
            both.files.map((one) => one.value.name),
            ["A", "B"],
          )
          // An edit by hand is seen, and so is a deletion.
          yield* fs.writeFileString(`${folder}/a.json`, '{ "version": 1, "name": "A, again" }')
          const edited = yield* until(files, (state) => state.files[0]?.value.name === "A, again")
          assert.notStrictEqual(edited.files[0]?.digest, both.files[0]?.digest)
          yield* fs.remove(`${folder}/b.json`)
          assert.deepStrictEqual(ids(yield* until(files, (state) => state.files.length === 1)), [
            "a",
          ])
        }),
      ),
  )

  it.live("names a file it cannot read, leaves it byte for byte, and reads the others", () =>
    withFiles((files, folder) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        yield* fs.makeDirectory(folder, { recursive: true })
        const bad = {
          "broken.json": "{ not json",
          "newer.json": '{ "version": 2, "name": "From the future" }\n',
          "unversioned.json": '{ "name": "No version" }',
          "shape.json": '{ "version": 1, "name": 3 }',
          "conflict.json": "<<<<<<< HEAD\n{}\n=======\n{}\n>>>>>>> branch\n",
        }
        for (const [name, text] of Object.entries(bad)) {
          yield* fs.writeFileString(`${folder}/${name}`, text)
        }
        yield* fs.writeFileString(`${folder}/fine.json`, '{ "version": 1, "name": "Fine" }')
        // Not files of the folder: hidden, another extension, a folder.
        yield* fs.writeFileString(`${folder}/.hidden.json`, "{}")
        yield* fs.writeFileString(`${folder}/README.md`, "# Things\n")
        yield* fs.makeDirectory(`${folder}/sub.json`)
        const state = yield* files.current
        assert.deepStrictEqual(ids(state), ["fine"])
        assert.deepStrictEqual(
          state.unreadable.map((one) => [one.id, one.kind]),
          [
            ["broken", "json"],
            ["conflict", "json"],
            ["newer", "version"],
            ["shape", "shape"],
            ["unversioned", "version"],
          ],
        )
        assert.isTrue(state.unreadable.every((one) => one.file === `${folder}/${one.id}.json`))
        assert.isTrue(state.unreadable.every((one) => one.reason !== ""))

        // Never written over, never removed, and the folder keeps working.
        for (const id of ["broken", "newer", "shape"]) {
          const written = yield* Effect.flip(files.write(id, thing("Mine")))
          assert.strictEqual(written.reason, "unreadable")
          const removed = yield* Effect.flip(files.remove(id))
          assert.strictEqual(removed.reason, "unreadable")
        }
        yield* files.write("mine", thing("Mine"))
        for (const [name, text] of Object.entries(bad)) {
          assert.strictEqual(yield* fs.readFileString(`${folder}/${name}`), text)
        }
        assert.deepStrictEqual(ids(files.peek()), ["fine", "mine"])
        assert.strictEqual(files.peek().unreadable.length, 5)
      }),
    ),
  )

  it.live("reads a file again once it is fixed, and a folder that went as empty", () =>
    withFiles((files, folder) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        yield* files.write("fixed", thing("Fixed"))
        yield* fs.writeFileString(`${folder}/fixed.json`, "{ not json")
        const broken = yield* until(files, (state) => state.unreadable.length === 1)
        assert.deepStrictEqual(ids(broken), [])
        yield* fs.writeFileString(`${folder}/fixed.json`, '{ "version": 1, "name": "Fixed" }')
        const fixed = yield* until(files, (state) => state.files.length === 1)
        assert.deepStrictEqual(fixed.unreadable, [])
        yield* fs.remove(folder, { recursive: true })
        const gone = yield* until(files, (state) => state.files.length === 0)
        assert.deepStrictEqual(gone, { files: [], unreadable: [] })
      }),
    ),
  )

  it.live(
    "refuses an id that is not a file name of its folder, and a value that does not encode",
    () =>
      withFiles((files, folder) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem
          for (const id of ["", "../x", "a/b", ".hidden", "a b", "x".repeat(101)]) {
            assert.strictEqual((yield* Effect.flip(files.write(id, thing("x")))).reason, "id", id)
            assert.strictEqual((yield* Effect.flip(files.remove(id))).reason, "id", id)
          }
          const invalid = yield* Effect.exit(
            files.write("ok", { version: 2, name: "x" } as unknown as Thing),
          )
          assert.isTrue(Exit.isFailure(invalid))
          assert.isFalse(yield* fs.exists(folder))
          assert.strictEqual((yield* Effect.flip(files.remove("nothing"))).reason, "missing")
        }),
      ),
  )

  it.live("reads a file written while its watcher was starting", () =>
    withFiles(
      (files, folder) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem
          yield* fs.makeDirectory(folder, { recursive: true })
          const late = yield* until(files, (state) => state.files.length === 1)
          assert.deepStrictEqual(ids(late), ["late"])
        }),
      lateDisk,
    ),
  )

  it.live("tells a change once: a touch of the folder tells nothing", () =>
    withFiles((files, folder) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const told: Array<number> = []
        yield* files.changes.pipe(
          Stream.runForEach((state) => Effect.sync(() => told.push(state.files.length))),
          Effect.forkScoped,
        )
        yield* Effect.sleep("50 millis")
        yield* files.write("a", thing("A"))
        yield* fs.writeFileString(`${folder}/.scratch.tmp`, "x")
        yield* Effect.sleep("500 millis")
        yield* fs.remove(`${folder}/.scratch.tmp`)
        yield* Effect.sleep("500 millis")
        assert.deepStrictEqual(told, [0, 1])
      }),
    ),
  )
})
