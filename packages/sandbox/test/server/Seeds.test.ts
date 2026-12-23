import { join } from "node:path"
import { DynamicImportLoader, loadProject } from "@daive/core/composition"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import { Effect, Exit, FileSystem, Schema } from "effect"
import {
  copySeedFiles,
  decodeSeedFile,
  listSeeds,
  loadSandboxPlugins,
  readSeedRepos,
  resolveSeed,
  SandboxUsageError,
  SEED_PROFILES,
  seedFolders,
  seedOrder,
  seedsFolderOf,
} from "../../src/server/index.ts"

/** The project of the sandbox's tests, with its seed `visited`. */
const PROJECT = join(import.meta.dirname, "..", "fixtures", "project")
const SEEDS = seedsFolderOf(PROJECT)

describe("the seeds of the test project", () => {
  it.effect("decode, and play cues that exist with arguments they take", () =>
    Effect.gen(function* () {
      const project = yield* loadProject(PROJECT)
      const plugins = yield* loadSandboxPlugins(project.plugins).pipe(
        Effect.provide(DynamicImportLoader.layer),
      )
      const cues = new Map<string, NonNullable<(typeof plugins)[number]["entry"]["cues"]>[number]>(
        plugins.flatMap(({ id, entry }) =>
          (entry.cues ?? []).map((cue) => [`${id}/${cue.name}`, cue] as const),
        ),
      )
      const folders = yield* seedFolders(SEEDS)
      assert.deepStrictEqual(folders, ["visited"])
      for (const name of folders) {
        assert.notInclude(SEED_PROFILES as ReadonlyArray<string>, name, `${name} is a base`)
        const seed = yield* resolveSeed(SEEDS, name)
        for (const { cue, args } of seed.cues) {
          const found = cues.get(cue)
          assert.isDefined(found, `${name} plays ${cue}, which no plugin has`)
          if (found?.args === undefined) {
            assert.isUndefined(args, `${name} gives arguments to ${cue}, which takes none`)
          } else {
            assert.isTrue(Exit.isSuccess(Schema.decodeUnknownExit(found.args)(args ?? {})))
          }
        }
      }
    }).pipe(Effect.provide(NodeServices.layer)),
  )

  it("refuses a stale version and an unknown key, so that a typo does not pass", () => {
    assert.isTrue(Exit.isFailure(Effect.runSyncExit(decodeSeedFile("version: 0\nbase: ready\n"))))
    assert.isTrue(
      Exit.isFailure(Effect.runSyncExit(decodeSeedFile("version: 1\nbase: ready\ncue: []\n"))),
    )
    // A seed names no language: the product speaks English.
    assert.isTrue(
      Exit.isFailure(Effect.runSyncExit(decodeSeedFile("version: 1\nbase: ready\nlanguage: en\n"))),
    )
    assert.isTrue(Exit.isSuccess(Effect.runSyncExit(decodeSeedFile("version: 1\nbase: empty\n"))))
  })
})

describe("seedOrder", () => {
  const orderOf = (...plugins: ReadonlyArray<readonly [string, ReadonlyArray<string>]>) =>
    seedOrder(plugins.map(([id, after]) => ({ id, after }))).map(({ id }) => id)

  it("writes the seed of a plugin after those of the plugins it needs or uses", () => {
    assert.deepStrictEqual(
      orderOf(
        ["pages", ["scripts", "views"]],
        ["agents", []],
        ["scripts", []],
        ["views", ["scripts"]],
      ),
      ["scripts", "views", "pages", "agents"],
    )
  })

  it("leaves none out: one it needs has no sandbox entry, or two need each other", () => {
    assert.deepStrictEqual(orderOf(["pages", ["scripts"]], ["agents", []]), ["pages", "agents"])
    assert.sameMembers(orderOf(["a", ["b"]], ["b", ["a"]], ["c", []]), ["a", "b", "c"])
  })
})

describe("resolveSeed", () => {
  it.effect("takes a base, a folder, and lists the valid names for any other", () =>
    Effect.gen(function* () {
      const ready = yield* resolveSeed(SEEDS, "ready")
      assert.deepStrictEqual(
        [ready.base, ready.cues, ready.files, ready.repos],
        ["ready", [], null, null],
      )
      const visited = yield* resolveSeed(SEEDS, "visited")
      assert.strictEqual(visited.base, "ready")
      assert.deepStrictEqual(visited.cues, [{ cue: "greeter/visitor", args: { name: "Seed" } }])
      assert.strictEqual(visited.files, join(SEEDS, "visited", "files"))
      const exit = yield* Effect.exit(resolveSeed(SEEDS, "nobody"))
      assert.isTrue(Exit.isFailure(exit))
      if (Exit.isFailure(exit)) {
        const [error] = exit.cause.reasons.flatMap((reason) =>
          reason._tag === "Fail" ? [reason.error] : [],
        )
        assert.instanceOf(error, SandboxUsageError)
        assert.match(error?.message ?? "", /empty, ready, heavy, visited, not nobody/)
      }
      assert.deepStrictEqual(yield* listSeeds(SEEDS), [
        { name: "empty", base: "empty" },
        { name: "ready", base: "ready" },
        { name: "heavy", base: "heavy" },
        { name: "visited", base: "ready" },
      ])
      // A project with no seeds of its own: the bases.
      assert.deepStrictEqual(
        (yield* listSeeds(join(PROJECT, "nowhere"))).map((seed) => seed.name),
        ["empty", "ready", "heavy"],
      )
    }).pipe(Effect.provide(NodeServices.layer)),
  )
})

describe("copySeedFiles", () => {
  it.effect("copies the files into the home, the placeholders of text files filled in", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const from = yield* fs.makeTempDirectoryScoped({ prefix: "daive-seed-files-" })
      const home = yield* fs.makeTempDirectoryScoped({ prefix: "daive-seed-home-" })
      yield* fs.makeDirectory(join(from, "user-home"), { recursive: true })
      yield* fs.writeFileString(
        join(from, "user-home", "notes.md"),
        "{{userHome}} {{repos}} {{home}}",
      )
      yield* fs.writeFile(join(from, "logo.bin"), new Uint8Array([0, 1, 2, 123, 123]))
      yield* copySeedFiles(from, home)
      assert.strictEqual(
        yield* fs.readFileString(join(home, "user-home", "notes.md")),
        `${join(home, "user-home")} ${home}/repos ${home}`,
      )
      assert.deepStrictEqual([...(yield* fs.readFile(join(home, "logo.bin")))], [0, 1, 2, 123, 123])
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )
})

describe("readSeedRepos", () => {
  it.effect("reads a seed's repositories: main, its branches and later commits", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const repos = yield* fs.makeTempDirectoryScoped({ prefix: "daive-seed-repos-" })
      const write = (path: string, text: string) =>
        Effect.gen(function* () {
          yield* fs.makeDirectory(join(repos, path, ".."), { recursive: true })
          yield* fs.writeFileString(join(repos, path), text)
        })
      yield* write(
        "shop/repo.yaml",
        "version: 1\nworkspace: shop\nbranches:\n  - name: cart\nlater:\n  - name: bump\n    message: Bump\n",
      )
      yield* write("shop/main/README.md", "# shop\n")
      yield* write("shop/branches/cart/cart.js", "export const cart = []\n")
      yield* write("shop/later/bump/README.md", "# shop, again\n")
      const [shop] = yield* readSeedRepos(repos)
      assert.deepStrictEqual(shop, {
        spec: {
          name: "shop",
          files: { "README.md": "# shop\n" },
          branches: [
            { name: "cart", files: { "cart.js": "export const cart = []\n" }, pushed: true },
          ],
          later: [{ message: "Bump", files: { "README.md": "# shop, again\n" } }],
        },
        workspace: "shop",
      })

      // A branch that commits nothing is refused.
      yield* write("empty/repo.yaml", "version: 1\nbranches:\n  - name: nothing\n")
      yield* write("empty/main/a.txt", "a\n")
      const refused = yield* Effect.flip(readSeedRepos(repos))
      assert.match(refused, /branches\/nothing holds no file/)
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )
})
