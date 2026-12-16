import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { MANIFEST_FILE } from "@daive/sdk/contracts"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import { Cause, Effect, Exit, FileSystem, type Scope } from "effect"
import {
  defineConfig,
  loadProject,
  PROJECT_CONFIG_FILE,
  SHARED_MODULES,
} from "../../src/project/index.ts"
import { TestApp } from "../../src/testing/index.ts"

/** The folder of the core's package: where the server resolves the shared modules from. */
const CORE = fileURLToPath(new URL("../../", import.meta.url))

/** A `daive-plugin.json`, with what a test adds to it (`dependencies`, `uses`). */
const manifest = (id: string, more: Readonly<Record<string, unknown>> = {}) =>
  JSON.stringify({ id, name: id, description: id, ...more })

const config = (value: unknown) => `export default ${JSON.stringify(value)}\n`

/**
 * A project written in a temporary folder: each file by its path from the root. The root is the
 * folder's real path, as `loadProject` gives the folders it finds through `node_modules`.
 */
const projectOf = Effect.fnUntraced(function* (files: Readonly<Record<string, string>>) {
  const fs = yield* FileSystem.FileSystem
  const root = yield* fs.realPath(yield* fs.makeTempDirectoryScoped({ prefix: "daive-project-" }))
  for (const [path, text] of Object.entries(files)) {
    yield* fs.makeDirectory(dirname(join(root, path)), { recursive: true })
    yield* fs.writeFileString(join(root, path), text)
  }
  return root
})

/** What `loadProject` refuses the project with. */
const refusal = (root: string) => Effect.flip(loadProject(root))

const run = <A, E>(effect: Effect.Effect<A, E, FileSystem.FileSystem | Scope.Scope>) =>
  effect.pipe(Effect.scoped, Effect.provide(NodeServices.layer))

describe("defineConfig", () => {
  it("returns what it is given: plain data, the very object", () => {
    const written = { name: "mine", plugins: ["./plugins/hello"] }
    assert.strictEqual(defineConfig(written), written)
  })

  it("takes a plugin with the options the project fixes for it", () => {
    const written = defineConfig({
      name: "mine",
      plugins: ["./plugins/hello", ["@acme/parcel", { greeting: "Hi", count: 2 }]],
    })
    assert.deepStrictEqual(written.plugins[1], ["@acme/parcel", { greeting: "Hi", count: 2 }])
  })
})

describe("a project", () => {
  it.effect("reads a plugin named by its folder and one named by its package", () =>
    run(
      Effect.gen(function* () {
        const root = yield* projectOf({
          [PROJECT_CONFIG_FILE]: config({
            name: "mine",
            plugins: ["./plugins/hello", "@acme/parcel"],
          }),
          [`plugins/hello/${MANIFEST_FILE}`]: manifest("hello"),
          "plugins/hello/src/server/index.ts": "export default {}\n",
          // Installed as pnpm does: the package in a store, a link to it in `node_modules`.
          [`store/parcel/${MANIFEST_FILE}`]: manifest("parcel"),
          "store/parcel/package.json": JSON.stringify({
            name: "@acme/parcel",
            version: "2.3.4",
            exports: { "./server": "./lib/main.js" },
          }),
          "store/parcel/lib/main.js": "export default {}\n",
          "node_modules/@acme/.keep": "",
        })
        const fs = yield* FileSystem.FileSystem
        yield* fs.symlink(join(root, "store", "parcel"), join(root, "node_modules/@acme/parcel"))

        const project = yield* loadProject(root)
        assert.strictEqual(project.root, root)
        assert.strictEqual(project.name, "mine")
        assert.deepStrictEqual(
          project.plugins.map(({ id, directory, origin, packageName, version, entries }) => ({
            id,
            directory,
            origin,
            packageName,
            version,
            entries,
          })),
          [
            {
              id: "hello",
              directory: join(root, "plugins", "hello"),
              origin: "local",
              packageName: undefined,
              version: undefined,
              entries: { server: join(root, "plugins/hello/src/server/index.ts") },
            },
            {
              id: "parcel",
              // The package's real folder, not the link it was found by.
              directory: join(root, "store", "parcel"),
              origin: "package",
              packageName: "@acme/parcel",
              version: "2.3.4",
              entries: { server: join(root, "store/parcel/lib/main.js") },
            },
          ],
        )
      }),
    ),
  )

  it.effect("carries the options of a pair on its plugin's source, and none for a name", () =>
    run(
      Effect.gen(function* () {
        const root = yield* projectOf({
          [PROJECT_CONFIG_FILE]: config({
            name: "mine",
            plugins: [
              ["./plugins/hello", { greeting: "Hi", nested: { on: true } }],
              "./plugins/bye",
            ],
          }),
          [`plugins/hello/${MANIFEST_FILE}`]: manifest("hello"),
          [`plugins/bye/${MANIFEST_FILE}`]: manifest("bye"),
        })
        const project = yield* loadProject(root)
        assert.deepStrictEqual(
          project.plugins.map(({ id, directory, options }) => ({ id, directory, options })),
          [
            {
              id: "hello",
              directory: join(root, "plugins", "hello"),
              options: { greeting: "Hi", nested: { on: true } },
            },
            { id: "bye", directory: join(root, "plugins", "bye"), options: {} },
          ],
        )
      }),
    ),
  )

  it.effect("is refused on an entry that is no name, folder or pair, saying which and why", () =>
    run(
      Effect.gen(function* () {
        const cases: ReadonlyArray<readonly [unknown, string]> = [
          [["./plugins/hello", "Hi"], "has options that are not an object"],
          [["./plugins/hello", null], "has options that are not an object"],
          [["./plugins/hello", ["Hi"]], "has options that are not an object"],
          [["./plugins/hello"], "is a list of 1 item, not a pair"],
          [["./plugins/hello", {}, {}], "is a list of 3 items, not a pair"],
          [[3, {}], "does not start with a package name or a folder"],
          [3, "is neither a string nor a pair"],
        ]
        for (const [entry, why] of cases) {
          const root = yield* projectOf({
            [PROJECT_CONFIG_FILE]: config({ name: "mine", plugins: ["./plugins/bye", entry] }),
            [`plugins/bye/${MANIFEST_FILE}`]: manifest("bye"),
          })
          const refused = yield* refusal(root)
          const said = JSON.stringify(entry)
          assert.strictEqual(refused.problem, "config", said)
          assert.include(refused.message, join(root, PROJECT_CONFIG_FILE), said)
          assert.include(refused.message, `at plugins[1], ${said}, which ${why}.`, said)
          // What an entry is, so that whoever wrote it knows what to write instead.
          assert.include(refused.message, '["./plugins/hello", { "greeting": "Hi" }]', said)
        }
      }),
    ),
  )

  it.effect("finds a package in the node_modules of a folder above its root", () =>
    run(
      Effect.gen(function* () {
        const above = yield* projectOf({
          [`node_modules/parcel/${MANIFEST_FILE}`]: manifest("parcel"),
          "node_modules/parcel/package.json": JSON.stringify({ name: "parcel", version: "1.0.0" }),
          [`projects/mine/${PROJECT_CONFIG_FILE}`]: config({ name: "mine", plugins: ["parcel"] }),
        })
        const project = yield* loadProject(join(above, "projects", "mine"))
        assert.deepStrictEqual(
          project.plugins.map(({ id, directory }) => ({ id, directory })),
          [{ id: "parcel", directory: join(above, "node_modules", "parcel") }],
        )
      }),
    ),
  )

  it.effect("is refused without a daive.config.ts, naming the folder", () =>
    run(
      Effect.gen(function* () {
        const root = yield* projectOf({ "package.json": "{}" })
        const refused = yield* refusal(root)
        assert.strictEqual(refused._tag, "ProjectRefused")
        assert.strictEqual(refused.problem, "no-config")
        assert.strictEqual(refused.root, root)
        assert.include(refused.message, root)
        assert.include(refused.message, PROJECT_CONFIG_FILE)
      }),
    ),
  )

  it.effect("is refused on a key the config does not have, naming it", () =>
    run(
      Effect.gen(function* () {
        const root = yield* projectOf({
          [PROJECT_CONFIG_FILE]: config({ name: "mine", plugins: [], theme: "dark" }),
        })
        const refused = yield* refusal(root)
        assert.strictEqual(refused.problem, "config")
        assert.include(refused.message, join(root, PROJECT_CONFIG_FILE))
        assert.include(refused.message, "theme")
      }),
    ),
  )

  it.effect("is refused on a config that lacks a key, or exports nothing by default", () =>
    run(
      Effect.gen(function* () {
        const lacking = yield* refusal(
          yield* projectOf({ [PROJECT_CONFIG_FILE]: config({ plugins: [] }) }),
        )
        assert.strictEqual(lacking.problem, "config")
        assert.include(lacking.message, "name")
        const silent = yield* refusal(
          yield* projectOf({ [PROJECT_CONFIG_FILE]: "export const name = 1\n" }),
        )
        assert.strictEqual(silent.problem, "config")
      }),
    ),
  )

  it.effect("is refused on a package that is not installed, with what to add", () =>
    run(
      Effect.gen(function* () {
        const root = yield* projectOf({
          [PROJECT_CONFIG_FILE]: config({ name: "mine", plugins: ["@acme/nowhere"] }),
        })
        const refused = yield* refusal(root)
        assert.strictEqual(refused.problem, "entry")
        assert.include(refused.message, '"@acme/nowhere"')
        assert.include(refused.message, join(root, "package.json"))
      }),
    ),
  )

  it.effect("is refused on a path that is no folder, naming where it looked", () =>
    run(
      Effect.gen(function* () {
        const root = yield* projectOf({
          [PROJECT_CONFIG_FILE]: config({ name: "mine", plugins: ["./plugins/nowhere"] }),
        })
        const refused = yield* refusal(root)
        assert.strictEqual(refused.problem, "entry")
        assert.include(refused.message, join(root, "plugins", "nowhere"))
      }),
    ),
  )

  it.effect("is refused on a folder without a manifest, and on a manifest that is not one", () =>
    run(
      Effect.gen(function* () {
        const bare = yield* projectOf({
          [PROJECT_CONFIG_FILE]: config({ name: "mine", plugins: ["./plugins/notes"] }),
          "plugins/notes/readme.md": "No plugin here.\n",
        })
        const refused = yield* refusal(bare)
        assert.strictEqual(refused.problem, "plugin")
        assert.include(refused.message, join(bare, "plugins", "notes"))
        assert.include(refused.message, MANIFEST_FILE)

        const broken = yield* projectOf({
          [PROJECT_CONFIG_FILE]: config({ name: "mine", plugins: ["./plugins/broken"] }),
          [`plugins/broken/${MANIFEST_FILE}`]: '{ "id": "Not An Id" }',
        })
        const unread = yield* refusal(broken)
        assert.strictEqual(unread.problem, "plugin")
        assert.include(unread.message, join(broken, "plugins", "broken"))
      }),
    ),
  )

  it.effect("is refused on two entries of one id, naming both", () =>
    run(
      Effect.gen(function* () {
        const root = yield* projectOf({
          [PROJECT_CONFIG_FILE]: config({
            name: "mine",
            plugins: ["./plugins/first", "./plugins/second"],
          }),
          [`plugins/first/${MANIFEST_FILE}`]: manifest("twin"),
          [`plugins/second/${MANIFEST_FILE}`]: manifest("twin"),
        })
        const refused = yield* refusal(root)
        assert.strictEqual(refused.problem, "duplicate-id")
        assert.include(refused.message, '"twin"')
        assert.include(refused.message, '"./plugins/first"')
        assert.include(refused.message, '"./plugins/second"')
      }),
    ),
  )

  it.effect("is refused when a plugin needs one the config does not list, naming both", () =>
    run(
      Effect.gen(function* () {
        const root = yield* projectOf({
          [PROJECT_CONFIG_FILE]: config({ name: "mine", plugins: ["./plugins/pages"] }),
          [`plugins/pages/${MANIFEST_FILE}`]: manifest("pages", { dependencies: ["templates"] }),
        })
        const refused = yield* refusal(root)
        assert.strictEqual(refused.problem, "dependency")
        assert.include(refused.message, '"pages"')
        assert.include(refused.message, '"templates"')
      }),
    ),
  )

  it.effect("loads with a plugin that uses one the config does not list: it is left off", () =>
    run(
      Effect.gen(function* () {
        const root = yield* projectOf({
          [PROJECT_CONFIG_FILE]: config({ name: "mine", plugins: ["./plugins/skills"] }),
          [`plugins/skills/${MANIFEST_FILE}`]: manifest("skills", { uses: ["agent"] }),
        })
        const project = yield* loadProject(root)
        assert.deepStrictEqual(
          project.plugins.map(({ id }) => id),
          ["skills"],
        )
      }),
    ),
  )
})

describe("the shared modules of a project", () => {
  /** A plugin that declares modules, and the copies installed in its own `node_modules`. */
  const plugin = (
    id: string,
    declares: Readonly<Record<string, Readonly<Record<string, string>>>>,
    installed: ReadonlyArray<string> = [],
    more: Readonly<Record<string, unknown>> = {},
  ): Readonly<Record<string, string>> => ({
    [`plugins/${id}/${MANIFEST_FILE}`]: manifest(id),
    [`plugins/${id}/package.json`]: JSON.stringify({
      name: id,
      version: "1.0.0",
      ...declares,
      ...more,
    }),
    ...Object.fromEntries(
      installed.map((name) => [
        `plugins/${id}/node_modules/${name}/package.json`,
        JSON.stringify({ name, version: "0.0.0" }),
      ]),
    ),
  })
  const listing = (...ids: ReadonlyArray<string>) => ({
    [PROJECT_CONFIG_FILE]: config({ name: "mine", plugins: ids.map((id) => `./plugins/${id}`) }),
  })

  it("are the five the core and the plugins hold as one", () => {
    assert.deepStrictEqual([...SHARED_MODULES].toSorted(), [
      "@daive/sdk",
      "@effect/atom-react",
      "effect",
      "react",
      "react-dom",
    ])
  })

  /** The server's own copy of `name`, as the core resolves it. */
  const serverCopy = (name: string) =>
    Effect.flatMap(FileSystem.FileSystem, (fs) => fs.realPath(join(CORE, "node_modules", name)))

  it.effect("refuse a copy of a module beside the server's, naming the module and both paths", () =>
    run(
      Effect.gen(function* () {
        const root = yield* projectOf({
          ...listing("copier"),
          ...plugin("copier", { dependencies: { effect: "4.2.0" } }, ["effect"]),
        })
        const refused = yield* refusal(root)
        assert.strictEqual(refused.problem, "module-twice")
        assert.include(refused.message, '"effect"')
        assert.include(refused.message, join(root, "plugins/copier/node_modules/effect"))
        // The server's own copy: the one this test's `effect` is, too.
        assert.include(refused.message, `the server loads ${yield* serverCopy("effect")}`)
        assert.include(refused.message, '"copier"')
      }),
    ),
  )

  it.effect("accept the server's own copy, reached through a link", () =>
    run(
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const root = yield* projectOf({
          ...listing("sharer"),
          ...plugin("sharer", { peerDependencies: { effect: "^4.2.0" } }),
          "node_modules/.keep": "",
        })
        yield* fs.symlink(join(CORE, "node_modules/effect"), join(root, "node_modules/effect"))
        const project = yield* loadProject(root)
        assert.deepStrictEqual(
          project.plugins.map(({ id }) => id),
          ["sharer"],
        )
      }),
    ),
  )

  /** An installed copy of a module: its `package.json`, in the `node_modules` of `folder`. */
  const copy = (folder: string, name: string): Readonly<Record<string, string>> => ({
    [join(folder, "node_modules", name, "package.json")]: JSON.stringify({
      name,
      version: "0.0.0",
    }),
  })

  it.effect("refuse the copy two plugins share when it is not the server's", () =>
    run(
      Effect.gen(function* () {
        const root = yield* projectOf({
          ...listing("one", "other"),
          ...plugin("one", { peerDependencies: { react: "^19.3.1" } }),
          ...plugin("other", { peerDependencies: { react: "^19.3.1" } }),
          // The two agree on the copy above them both; the server holds another.
          ...copy("plugins", "react"),
        })
        const refused = yield* refusal(root)
        assert.strictEqual(refused.problem, "module-twice")
        assert.include(refused.message, '"react"')
        assert.include(refused.message, `the server loads ${yield* serverCopy("react")}`)
        assert.include(
          refused.message,
          `the plugin "one" loads ${join(root, "plugins/node_modules/react")}`,
        )
      }),
    ),
  )

  it.effect("refuse the project's own copy of a module the server holds another of", () =>
    run(
      Effect.gen(function* () {
        // No plugin declares it: a plugin written as a bare folder would still import through it.
        const root = yield* projectOf({ ...listing(), ...copy(".", "effect") })
        const refused = yield* refusal(root)
        assert.strictEqual(refused.problem, "module-twice")
        assert.include(refused.message, "the server loads ")
        assert.include(
          refused.message,
          `the project (${root}) loads ${join(root, "node_modules/effect")}`,
        )
      }),
    ),
  )

  it.effect("refuse a copy beside the core's, the core being a package of the project", () =>
    run(
      Effect.gen(function* () {
        // Another core than the one running: the web shell would be built from its folder.
        const core = "node_modules/@daive/core"
        const root = yield* projectOf({
          ...listing(),
          [`${core}/package.json`]: JSON.stringify({ name: "@daive/core" }),
          ...copy(core, "react-dom"),
        })
        const refused = yield* refusal(root)
        assert.strictEqual(refused.problem, "module-twice")
        assert.include(refused.message, '"react-dom"')
        assert.include(refused.message, `the server loads ${yield* serverCopy("react-dom")}`)
        assert.include(
          refused.message,
          `the core (${join(root, core)}) loads ${join(root, core, "node_modules/react-dom")}`,
        )
      }),
    ),
  )

  it.effect("accept one copy for the server, the core, the project and every plugin", () =>
    run(
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const root = yield* projectOf({
          ...listing("one", "other"),
          ...plugin("one", { peerDependencies: { react: "^19.3.1" } }),
          ...plugin("other", { dependencies: { react: "^19.3.1" } }),
          "node_modules/@daive/.keep": "",
        })
        // Installed as a workspace installs them: links to the very folders the server runs from.
        yield* fs.symlink(join(CORE, "node_modules/react"), join(root, "node_modules/react"))
        yield* fs.symlink(CORE, join(root, "node_modules/@daive/core"))
        const project = yield* loadProject(root)
        assert.deepStrictEqual(
          project.plugins.map(({ id }) => id),
          ["one", "other"],
        )
      }),
    ),
  )

  it.effect("refuse a declared module that is not installed, with the line to add", () =>
    run(
      Effect.gen(function* () {
        const root = yield* projectOf({
          ...listing("wanting"),
          ...plugin("wanting", { peerDependencies: { react: "^19.3.1" } }),
        })
        const refused = yield* refusal(root)
        assert.strictEqual(refused.problem, "module-missing")
        assert.include(refused.message, '"wanting"')
        assert.include(refused.message, '"react": "^19.3.1"')
        assert.include(refused.message, join(root, "package.json"))
      }),
    ),
  )

  /** A package that is the plugin `id`, and says it needs react of whoever installs it. */
  const wanting = (folder: string, id: string, more: Readonly<Record<string, unknown>> = {}) => ({
    [`${folder}/${MANIFEST_FILE}`]: manifest(id),
    [`${folder}/package.json`]: JSON.stringify({
      name: id,
      version: "1.0.0",
      peerDependencies: { react: "^19.3.1" },
      ...more,
    }),
  })

  // The line to add is told by where the plugin looks, which is not always the project's folder.
  it.effect("name the project's package.json for a plugin installed in its node_modules", () =>
    run(
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        // As pnpm installs: the package in a store under `node_modules`, a link to it beside.
        const store = "node_modules/.pnpm/parcel@1.0.0/node_modules/parcel"
        const root = yield* projectOf({
          "package.json": "{}",
          [PROJECT_CONFIG_FILE]: config({ name: "mine", plugins: ["parcel"] }),
          ...wanting(store, "parcel"),
        })
        yield* fs.symlink(join(root, store), join(root, "node_modules/parcel"))
        const refused = yield* refusal(root)
        assert.strictEqual(refused.problem, "module-missing")
        assert.include(refused.message, `"dependencies" of ${join(root, "package.json")},`)
      }),
    ),
  )

  it.effect("name the package.json of the folder above that installed the plugin", () =>
    run(
      Effect.gen(function* () {
        const above = yield* projectOf({
          "package.json": "{}",
          ...wanting("node_modules/parcel", "parcel"),
          "projects/mine/package.json": "{}",
          [`projects/mine/${PROJECT_CONFIG_FILE}`]: config({ name: "mine", plugins: ["parcel"] }),
        })
        const root = join(above, "projects", "mine")
        const refused = yield* refusal(root)
        assert.strictEqual(refused.problem, "module-missing")
        assert.include(refused.message, '"react": "^19.3.1"')
        // The project's `node_modules` is not where `above/node_modules/parcel` looks.
        assert.include(refused.message, `"dependencies" of ${join(above, "package.json")},`)
        assert.notInclude(refused.message, join(root, "package.json"))
      }),
    ),
  )

  it.effect("name the plugin's own package.json for one written elsewhere and linked in", () =>
    run(
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        // A workspace: the plugin written in `plugins/`, the project beside it, in `examples/`.
        const workspace = yield* projectOf({
          ...wanting("plugins/parcel", "parcel"),
          "examples/mine/package.json": "{}",
          [`examples/mine/${PROJECT_CONFIG_FILE}`]: config({ name: "mine", plugins: ["parcel"] }),
          "examples/mine/node_modules/.keep": "",
        })
        const root = join(workspace, "examples", "mine")
        const written = join(workspace, "plugins", "parcel")
        yield* fs.symlink(written, join(root, "node_modules/parcel"))

        const refused = yield* refusal(root)
        assert.strictEqual(refused.problem, "module-missing")
        assert.include(refused.message, '"react": "^19.3.1"')
        assert.include(refused.message, `"devDependencies" of ${join(written, "package.json")},`)
        // The project's own is named only to say that it is not the place.
        assert.notInclude(refused.message, `of ${join(root, "package.json")}`)

        // Asked for there already: what is missing is the install, not a line.
        yield* fs.writeFileString(
          join(written, "package.json"),
          JSON.stringify({
            name: "parcel",
            peerDependencies: { react: "^19.3.1" },
            devDependencies: { react: "^19.3.1" },
          }),
        )
        const again = yield* refusal(root)
        assert.strictEqual(again.problem, "module-missing")
        assert.include(again.message, `${join(written, "package.json")} asks for it already`)
        assert.notInclude(again.message, "Add the line")
      }),
    ),
  )

  it.effect("ask a plugin for no module it does not declare, nor for a peer it says optional", () =>
    run(
      Effect.gen(function* () {
        const root = yield* projectOf({
          ...listing("quiet", "optional"),
          // A copy of its own that it does not declare, and a development tool: not asked for.
          ...plugin("quiet", { devDependencies: { react: "^19.3.1", effect: "4.2.0" } }, [
            "effect",
          ]),
          ...plugin("optional", { peerDependencies: { "react-dom": "^19.3.1" } }, [], {
            peerDependenciesMeta: { "react-dom": { optional: true } },
          }),
        })
        const project = yield* loadProject(root)
        assert.deepStrictEqual(
          project.plugins.map(({ id }) => id),
          ["quiet", "optional"],
        )
      }),
    ),
  )
})

describe("TestApp", () => {
  it.effect("refuses a folder that is no project, and says what to give it", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const empty = yield* fs.realPath(yield* fs.makeTempDirectoryScoped({ prefix: "daive-none-" }))
      const exit = yield* Effect.void.pipe(Effect.provide(TestApp({ project: empty })), Effect.exit)
      assert.isTrue(Exit.isFailure(exit))
      const said = Exit.isFailure(exit) ? Cause.pretty(exit.cause) : ""
      assert.include(said, `${empty} holds no ${PROJECT_CONFIG_FILE}`)
      assert.include(said, '"project"')
      assert.include(said, '"plugins"')
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )
})
