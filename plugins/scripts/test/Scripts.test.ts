import { isTextKey, PluginManifest, type Refused } from "@daive/sdk/contracts"
import { Catalog, PluginContext } from "@daive/sdk/server"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import { Effect, Exit, FileSystem, Layer, Option, Path, Stream } from "effect"
import { digestOfFingerprints } from "../src/server/application/folderFiles.ts"
import { type SaveScriptInput, Scripts } from "../src/server/application/Scripts.ts"
import { changedFiles } from "../src/server/domain/scriptFolder.ts"
import type { ScriptFile, ScriptInfo } from "../src/shared/script.ts"

const file: ScriptFile = {
  version: 1,
  title: "Ready",
  description: "Says the branch is ready.",
  inputs: [{ name: "branch", type: "text", label: { literal: "Branch" } }],
  outputs: [],
  bindings: [],
  effects: "local",
}

const CODE = `export default async function () {\n  return {}\n}\n`

const fresh = (name: string, more: Partial<SaveScriptInput> = {}): SaveScriptInput => ({
  previous: null,
  name,
  file,
  code: CODE,
  base: null,
  force: false,
  ...more,
})

/** What the plugin knows of itself: its folders under `root`, the scripts in `<root>/project/scripts`. */
const contextAt = (root: string) => ({
  manifest: new PluginManifest({
    id: "scripts",
    name: "Scripts",
    description: "",
    category: "automations",
  }),
  directory: root,
  dataDirectory: `${root}/data`,
  authoredDirectory: `${root}/project/scripts`,
  claudeDirectory: null,
  mode: "test" as const,
})

/** A catalog that never says: no schema to follow. */
const noCatalog = Layer.succeed(
  Catalog,
  Catalog.of({ changes: Stream.never } as unknown as Catalog["Service"]),
)

/** The service on a temporary folder standing for the project. */
const withScripts = <A, E>(
  body: (folder: string) => Effect.Effect<A, E, Scripts | FileSystem.FileSystem | Path.Path>,
) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const root = yield* fs.makeTempDirectoryScoped({ prefix: "T-scripts-" })
    const context = contextAt(root)
    yield* fs.makeDirectory(`${root}/project`, { recursive: true })
    return yield* body(context.authoredDirectory).pipe(
      Effect.provide(
        Scripts.layer.pipe(
          Layer.provide(Layer.merge(Layer.succeed(PluginContext, context), noCatalog)),
        ),
      ),
    )
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer))

const refusal = (exit: Exit.Exit<unknown, Refused>) =>
  Exit.isFailure(exit)
    ? Option.match(Exit.findErrorOption(exit), {
        onNone: () => null,
        onSome: (error) => ({
          key: isTextKey(error.message) ? error.message.key : null,
          at: (error.issues ?? []).map((issue) => `${issue.at}:${issue.code}`),
        }),
      })
    : null

/** Waits until the list holds what `seen` says, as the watcher or the poll reads it. */
const listedWhen = (seen: (all: ReadonlyArray<ScriptInfo>) => boolean) =>
  Effect.gen(function* () {
    const scripts = yield* Scripts
    return yield* scripts.changes.pipe(
      Stream.filter(seen),
      Stream.runHead,
      Effect.timeout("8 seconds"),
      Effect.map(Option.getOrThrow),
    )
  })

describe("the scripts", () => {
  it.live("makes no folder in the project until a script is saved", () =>
    withScripts((folder) =>
      Effect.gen(function* () {
        const scripts = yield* Scripts
        const fs = yield* FileSystem.FileSystem
        assert.strictEqual(scripts.folder, folder)
        assert.deepStrictEqual(yield* scripts.list, [])
        assert.isFalse(yield* fs.exists(folder))
      }),
    ),
  )

  it.live("saves a script as its folder: script.json, script.ts, and a one-line tsconfig", () =>
    withScripts((folder) =>
      Effect.gen(function* () {
        const scripts = yield* Scripts
        const fs = yield* FileSystem.FileSystem
        const saved = yield* scripts.save(fresh("ready"))
        assert.strictEqual(saved.name, "ready")
        assert.deepStrictEqual(saved.issues, [])
        assert.deepStrictEqual(saved.file, file)
        assert.strictEqual(yield* fs.readFileString(`${folder}/ready/script.ts`), CODE)
        const json = JSON.parse(yield* fs.readFileString(`${folder}/ready/script.json`))
        assert.strictEqual(json.$schema, "../.types/script.schema.json")
        assert.strictEqual(json.version, 1)
        assert.strictEqual(
          yield* fs.readFileString(`${folder}/ready/tsconfig.json`),
          '{"extends":"../.types/ready.json"}\n',
        )
        // No folder of Daive's inside the script's, and no temporary file left.
        assert.deepStrictEqual((yield* fs.readDirectory(`${folder}/ready`)).toSorted(), [
          "script.json",
          "script.ts",
          "tsconfig.json",
        ])
        assert.deepStrictEqual(
          (yield* scripts.list).map((one) => one.name),
          ["ready"],
        )
        const source = yield* scripts.source("ready")
        assert.strictEqual(source.code, CODE)
        assert.strictEqual(source.digest, saved.digest)
        assert.strictEqual(yield* scripts.folderOf("ready"), `${folder}/ready`)
      }),
    ),
  )

  it.live("refuses a script with issues, by field, before anything is written", () =>
    withScripts((folder) =>
      Effect.gen(function* () {
        const scripts = yield* Scripts
        const fs = yield* FileSystem.FileSystem
        const empty = yield* Effect.exit(
          scripts.save(fresh("ready", { file: { ...file, description: "" } })),
        )
        assert.deepStrictEqual(refusal(empty), {
          key: "scripts.refused.saveRefused",
          at: ["description:scripts.issue.descriptionEmpty"],
        })
        for (const name of ["Bad Name", "../escape", ".types", "a/b"]) {
          const bad = yield* Effect.exit(scripts.save(fresh(name)))
          assert.deepStrictEqual(refusal(bad)?.at, ["name:scripts.issue.nameInvalid"], name)
        }
        assert.isFalse(yield* fs.exists(folder))
        assert.deepStrictEqual(
          (yield* scripts.check("ready", { ...file, description: " " })).map((one) => one.at),
          ["description"],
        )
      }),
    ),
  )

  it.live("refuses a name another script has, for a new one and for a rename", () =>
    withScripts(() =>
      Effect.gen(function* () {
        const scripts = yield* Scripts
        const one = yield* scripts.save(fresh("one"))
        yield* scripts.save(fresh("two"))
        const again = yield* Effect.exit(scripts.save(fresh("one")))
        assert.deepStrictEqual(refusal(again), {
          key: "scripts.refused.nameTaken",
          at: ["name:scripts.refused.nameTaken"],
        })
        const onto = yield* Effect.exit(
          scripts.save(fresh("two", { previous: "one", base: one.digest })),
        )
        assert.strictEqual(refusal(onto)?.key, "scripts.refused.nameTaken")
        const unknown = yield* Effect.exit(scripts.save(fresh("three", { previous: "nope" })))
        assert.strictEqual(refusal(unknown)?.key, "scripts.refused.unknown")
      }),
    ),
  )

  it.live("refuses a save over a folder that changed on disk, unless forced", () =>
    withScripts((folder) =>
      Effect.gen(function* () {
        const scripts = yield* Scripts
        const fs = yield* FileSystem.FileSystem
        const saved = yield* scripts.save(fresh("ready"))
        // Any file of the folder counts, not only script.json and script.ts.
        yield* fs.writeFileString(`${folder}/ready/format.ts`, "export const x = 1\n")
        const stale = yield* Effect.exit(
          scripts.save(fresh("ready", { previous: "ready", base: saved.digest, code: "// mine" })),
        )
        assert.strictEqual(refusal(stale)?.key, "scripts.refused.changedOnDisk")
        assert.strictEqual(yield* fs.readFileString(`${folder}/ready/script.ts`), CODE)
        const now = yield* scripts.get("ready")
        assert.notStrictEqual(now.digest, saved.digest)
        const forced = yield* scripts.save(
          fresh("ready", { previous: "ready", base: saved.digest, code: "// mine", force: true }),
        )
        assert.strictEqual(yield* fs.readFileString(`${folder}/ready/script.ts`), "// mine")
        // The other files of the folder stay.
        assert.isTrue(yield* fs.exists(`${folder}/ready/format.ts`))
        const again = yield* scripts.save(
          fresh("ready", { previous: "ready", base: forced.digest, code: CODE }),
        )
        assert.strictEqual(yield* fs.readFileString(`${folder}/ready/script.ts`), CODE)
        assert.notStrictEqual(again.digest, forced.digest)
      }),
    ),
  )

  it.live(
    "renames a script with its folder, its own keys and files, and points its tsconfig again",
    () =>
      withScripts((folder) =>
        Effect.gen(function* () {
          const scripts = yield* Scripts
          const fs = yield* FileSystem.FileSystem
          yield* scripts.save(fresh("old"))
          const json = JSON.parse(yield* fs.readFileString(`${folder}/old/script.json`))
          yield* fs.writeFileString(
            `${folder}/old/script.json`,
            JSON.stringify({ ...json, owner: "me" }),
          )
          yield* fs.writeFileString(`${folder}/old/lib.ts`, "export const y = 2\n")
          const base = (yield* scripts.get("old")).digest
          const renamed = yield* scripts.save(fresh("new", { previous: "old", base }))
          assert.strictEqual(renamed.name, "new")
          assert.isFalse(yield* fs.exists(`${folder}/old`))
          assert.isTrue(yield* fs.exists(`${folder}/new/lib.ts`))
          const after = JSON.parse(yield* fs.readFileString(`${folder}/new/script.json`))
          assert.strictEqual(after.owner, "me")
          assert.strictEqual(
            yield* fs.readFileString(`${folder}/new/tsconfig.json`),
            '{"extends":"../.types/new.json"}\n',
          )
          assert.deepStrictEqual(
            (yield* scripts.list).map((one) => one.name),
            ["new"],
          )
        }),
      ),
  )

  it.live("lists a folder whatever is in it, with what keeps it from running", () =>
    withScripts((folder) =>
      Effect.gen(function* () {
        const scripts = yield* Scripts
        const fs = yield* FileSystem.FileSystem
        yield* fs.makeDirectory(`${folder}/broken`, { recursive: true })
        yield* fs.writeFileString(`${folder}/broken/script.json`, "{ not json")
        yield* fs.writeFileString(`${folder}/broken/script.ts`, CODE)
        yield* fs.makeDirectory(`${folder}/bare`, { recursive: true })
        yield* fs.makeDirectory(`${folder}/Not-A-Script`, { recursive: true })
        yield* fs.makeDirectory(`${folder}/.types`, { recursive: true })
        yield* fs.writeFileString(`${folder}/README.md`, "Scripts.\n")
        yield* scripts.refresh
        const all = yield* scripts.list
        assert.deepStrictEqual(
          all.map((one) => one.name),
          ["bare", "broken"],
        )
        const issuesOf = (name: string) =>
          all.find((one) => one.name === name)?.issues.map((issue) => `${issue.at}:${issue.code}`)
        assert.deepStrictEqual(issuesOf("broken"), ["file:scripts.issue.fileUnreadable"])
        assert.deepStrictEqual(issuesOf("bare"), [
          "file:scripts.issue.fileUnreadable",
          "code:scripts.issue.noProgram",
        ])
        assert.strictEqual(all.find((one) => one.name === "bare")?.file.description, "")
        const missing = yield* Effect.exit(scripts.get("Not-A-Script"))
        assert.strictEqual(refusal(missing)?.key, "scripts.refused.unknown")
        const outOfFolder = yield* Effect.exit(scripts.folderOf("../project"))
        assert.strictEqual(refusal(outOfFolder)?.key, "scripts.refused.unknown")
      }),
    ),
  )

  it.live("digests every file of the folder, dot files included, but its tsconfig", () =>
    withScripts((folder) =>
      Effect.gen(function* () {
        const scripts = yield* Scripts
        const fs = yield* FileSystem.FileSystem
        const saved = yield* scripts.save(fresh("ready"))
        const before = (yield* scripts.reading("ready")).fingerprints
        assert.deepStrictEqual(
          before.map((one) => one.path),
          ["script.json", "script.ts"],
        )
        yield* fs.writeFileString(`${folder}/ready/tsconfig.json`, '{"extends":"../x.json"}\n')
        yield* fs.writeFileString(`${folder}/ready/.script.ts.1734000000000.tmp`, "// a save\n")
        assert.strictEqual((yield* scripts.get("ready")).digest, saved.digest)
        yield* fs.makeDirectory(`${folder}/ready/lib`, { recursive: true })
        yield* fs.writeFileString(`${folder}/ready/lib/a.ts`, "export const a = 1\n")
        yield* fs.writeFileString(`${folder}/ready/.impl.ts`, "export const b = 1\n")
        yield* fs.writeFileString(`${folder}/ready/script.ts`, "// changed\n")
        const after = (yield* scripts.reading("ready")).fingerprints
        assert.deepStrictEqual(changedFiles(before, after), [".impl.ts", "lib/a.ts", "script.ts"])
        assert.notStrictEqual((yield* scripts.get("ready")).digest, saved.digest)
        assert.deepStrictEqual((yield* scripts.get("ready")).issues, [])
      }),
    ),
  )

  it.live("keeps the declared writes, in script.json and in what it reads", () =>
    withScripts((folder) =>
      Effect.gen(function* () {
        const scripts = yield* Scripts
        const fs = yield* FileSystem.FileSystem
        const without = yield* scripts.save(fresh("ready"))
        assert.notProperty(
          JSON.parse(yield* fs.readFileString(`${folder}/ready/script.json`)),
          "writes",
        )
        const saved = yield* scripts.save(
          fresh("ready", {
            previous: "ready",
            base: without.digest,
            file: { ...file, writes: ["gitlab.add_labels"] },
          }),
        )
        assert.deepStrictEqual(saved.file.writes, ["gitlab.add_labels"])
        // `script.json` is of the folder: declaring one more write is a folder that changed.
        assert.notStrictEqual(saved.digest, without.digest)
        const json = JSON.parse(yield* fs.readFileString(`${folder}/ready/script.json`))
        assert.strictEqual(json.version, 1)
        assert.deepStrictEqual(json.writes, ["gitlab.add_labels"])
      }),
    ),
  )

  it.live("reads script.json once: what it declares is what its fingerprint covers", () =>
    Effect.gen(function* () {
      const real = yield* FileSystem.FileSystem
      const root = yield* real.makeTempDirectoryScoped({ prefix: "T-scripts-" })
      const context = contextAt(root)
      const json = `${context.authoredDirectory}/ready/script.json`
      const wider = JSON.stringify({ ...file, writes: ["gitlab.approve"] })
      let pulling = false
      // A pull that lands right after the first time script.json is read.
      const pulled = Effect.suspend(() =>
        pulling ? Effect.orDie(real.writeFileString(json, wider)) : Effect.void,
      )
      const racing: FileSystem.FileSystem = {
        ...real,
        readFile: (at) => Effect.tap(real.readFile(at), () => (at === json ? pulled : Effect.void)),
        readFileString: (at, encoding) =>
          Effect.tap(real.readFileString(at, encoding), () => (at === json ? pulled : Effect.void)),
      }
      yield* Effect.gen(function* () {
        const scripts = yield* Scripts
        const saved = yield* scripts.save(fresh("ready"))
        pulling = true
        const { script, fingerprints } = yield* scripts.reading("ready")
        pulling = false
        // Both of the file before, or both of the file after: never one of each.
        assert.isUndefined(script.file.writes)
        assert.strictEqual(script.digest, saved.digest)
        assert.strictEqual(digestOfFingerprints(fingerprints), saved.digest)
        const next = yield* scripts.reading("ready")
        assert.deepStrictEqual(next.script.file.writes, ["gitlab.approve"])
        assert.notStrictEqual(next.script.digest, saved.digest)
      }).pipe(
        Effect.provide(
          Scripts.layer.pipe(
            Layer.provide(
              Layer.mergeAll(
                noCatalog,
                Layer.succeed(PluginContext, context),
                Layer.succeed(FileSystem.FileSystem, racing),
              ),
            ),
          ),
        ),
      )
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )

  it.live("takes a link or a node_modules in the folder as an issue, never reading it", () =>
    withScripts((folder) =>
      Effect.gen(function* () {
        const scripts = yield* Scripts
        const fs = yield* FileSystem.FileSystem
        const path = yield* Path.Path
        yield* scripts.save(fresh("ready"))
        const outside = path.join(path.dirname(folder), "outside.ts")
        yield* fs.writeFileString(outside, "export const o = 1\n")
        yield* fs.symlink(outside, `${folder}/ready/linked.ts`)
        yield* fs.symlink(path.dirname(folder), `${folder}/ready/up`)
        yield* fs.makeDirectory(`${folder}/ready/lib/node_modules/x`, { recursive: true })
        yield* fs.writeFileString(`${folder}/ready/lib/node_modules/x/index.js`, "1")
        assert.deepStrictEqual(
          (yield* scripts.reading("ready")).fingerprints.map((one) => one.path),
          ["lib/node_modules/", "linked.ts", "script.json", "script.ts", "up"],
        )
        const info = yield* scripts.get("ready")
        assert.deepStrictEqual(
          info.issues.map((issue) => [issue.at, issue.code]),
          [
            ["code", "scripts.issue.link"],
            ["code", "scripts.issue.link"],
            ["code", "scripts.issue.packages"],
          ],
        )
        // What a link leads to is never read: its change changes nothing.
        yield* fs.writeFileString(outside, "export const o = 2\n")
        assert.strictEqual((yield* scripts.get("ready")).digest, info.digest)
      }),
    ),
  )

  it.live("takes a link or a node_modules as an issue under a name the digest leaves out", () =>
    withScripts((folder) =>
      Effect.gen(function* () {
        const scripts = yield* Scripts
        const fs = yield* FileSystem.FileSystem
        const path = yield* Path.Path
        yield* scripts.save(fresh("ready"))
        yield* fs.symlink(path.dirname(folder), `${folder}/ready/.vscode`)
        yield* fs.makeDirectory(`${folder}/ready/.idea/node_modules/x`, { recursive: true })
        yield* fs.symlink(path.dirname(folder), `${folder}/ready/.idea/up`)
        yield* fs.writeFileString(`${folder}/ready/.idea/workspace.xml`, "<x/>")
        yield* fs.writeFileString(`${folder}/ready/.DS_Store`, "\0")
        assert.deepStrictEqual(
          (yield* scripts.reading("ready")).fingerprints.map((one) => one.path),
          [".idea/node_modules/", ".idea/up", ".vscode", "script.json", "script.ts"],
        )
        assert.deepStrictEqual(
          (yield* scripts.get("ready")).issues.map((issue) => issue.code),
          ["scripts.issue.link", "scripts.issue.link", "scripts.issue.packages"],
        )
      }),
    ),
  )

  it.live("reads a script written by hand, and one deleted by hand goes", () =>
    withScripts((folder) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const byHand = (all: ReadonlyArray<ScriptInfo>) => all.find((one) => one.name === "by-hand")
        yield* fs.makeDirectory(`${folder}/by-hand`, { recursive: true })
        yield* fs.writeFileString(
          `${folder}/by-hand/script.json`,
          JSON.stringify({ ...file, description: "Written by hand." }),
        )
        // Seen half written, as a person's editor may leave it: its program is missing.
        const half = yield* listedWhen(
          (all) => byHand(all)?.file.description === "Written by hand.",
        )
        assert.deepStrictEqual(
          byHand(half)?.issues.map((issue) => issue.at),
          ["code"],
        )
        // The list settles by itself on the whole script, once its program is there.
        yield* fs.writeFileString(`${folder}/by-hand/script.ts`, CODE)
        const whole = yield* listedWhen((all) => byHand(all)?.issues.length === 0)
        assert.strictEqual(byHand(whole)?.file.description, "Written by hand.")
        yield* fs.remove(`${folder}/by-hand`, { recursive: true })
        yield* listedWhen((all) => all.length === 0)
        assert.isFalse(yield* fs.exists(`${folder}/by-hand/tsconfig.json`))
      }),
    ),
  )

  it.live("deletes a script's folder, and refuses one that does not exist", () =>
    withScripts((folder) =>
      Effect.gen(function* () {
        const scripts = yield* Scripts
        const fs = yield* FileSystem.FileSystem
        yield* scripts.save(fresh("ready"))
        yield* scripts.remove("ready")
        assert.isFalse(yield* fs.exists(`${folder}/ready`))
        assert.deepStrictEqual(yield* scripts.list, [])
        const again = yield* Effect.exit(scripts.remove("ready"))
        assert.strictEqual(refusal(again)?.key, "scripts.refused.unknown")
        const outside = yield* Effect.exit(scripts.remove(".."))
        assert.strictEqual(refusal(outside)?.key, "scripts.refused.unknown")
        assert.isTrue(yield* fs.exists(folder))
      }),
    ),
  )
})
