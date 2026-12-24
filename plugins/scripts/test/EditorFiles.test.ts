import { execFile } from "node:child_process"
import { existsSync } from "node:fs"
import { createRequire } from "node:module"
import { dirname, join } from "node:path"
import {
  type CatalogSnapshot,
  type DeclaredStore,
  isTextKey,
  type Launchable,
  literal,
  type OperationInfo,
  Plugin,
  PluginManifest,
  type Refused,
} from "@daive/sdk/contracts"
import { Catalog, PluginContext, Plugins } from "@daive/sdk/server"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import { Effect, Exit, FileSystem, Layer, Option, SubscriptionRef } from "effect"
import { EditorFiles, RUNTIME_MODULE_FILES } from "../src/server/application/EditorFiles.ts"
import { Scripts } from "../src/server/application/Scripts.ts"
import type { ScriptFile } from "../src/shared/script.ts"

/** The workspace's TypeScript. */
const TSC = join(
  dirname(createRequire(import.meta.url).resolve("typescript/package.json")),
  "bin",
  "tsc",
)

/** The runtime's `daive:core`, and what the plugins' functions call. */
const CORE_FILE = RUNTIME_MODULE_FILES.core ?? ""
const FUNCTIONS_FILE = RUNTIME_MODULE_FILES["@functions"] ?? ""

const file: ScriptFile = {
  version: 1,
  description: "Says the branch is ready.",
  inputs: [{ name: "branch", type: "text", label: { literal: "The branch" } }],
  outputs: [],
  bindings: [],
  effects: "local",
}

const readMr: OperationInfo = {
  id: "gitlab.get_merge_request",
  plugin: "gitlab",
  kind: "gitlab.merge_request",
  label: literal("Read"),
  description: "Reads the merge request.",
  inputs: [],
  outputs: [],
  effect: "read",
  confirm: false,
  trust: "outside",
}

const STORE: DeclaredStore = {
  plugin: "gitlab",
  kinds: [
    { kind: "gitlab.project", id: "number", fields: {} },
    {
      kind: "gitlab.merge_request",
      id: "string",
      fields: {
        project: { ref: "gitlab.project" },
        state: "string",
        draft: "boolean",
        labels: "string[]",
      },
    },
  ],
  sources: [{ source: "gitlab.synced", label: literal("Synced"), kinds: ["gitlab.merge_request"] }],
}

const review: Launchable = {
  subject: { kind: "agent", name: "review" },
  digest: "d",
  label: literal("Review"),
  description: literal("Reviews."),
  inputs: [],
  outputs: [],
  bindings: [],
  placement: { _tag: "Here" },
  effects: "local",
  issues: [],
}

const snapshotOf = (
  functions: ReadonlyArray<OperationInfo>,
  launchables: ReadonlyArray<Launchable> = [],
  stores: ReadonlyArray<DeclaredStore> = [],
): CatalogSnapshot => ({
  targetKinds: [],
  actionKinds: [],
  operations: [],
  functions,
  stores,
  tools: [],
  launchables,
  unlisted: [],
  schemas: [],
  variables: [],
})

const pluginOf = (id: string, name: string) =>
  new Plugin({
    manifest: new PluginManifest({ id, name, description: "", category: "automations" }),
    state: "active",
    enabled: true,
    error: null,
    server: true,
    web: false,
  })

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

interface Harness {
  readonly root: string
  readonly scriptsFolder: string
  readonly modulesFolder: string
  readonly catalog: SubscriptionRef.SubscriptionRef<CatalogSnapshot>
}

/**
 * The service on a temporary folder standing for the project, with a catalog the test moves and
 * the plugins `gitlab` (GitLab) and `scripts`.
 */
const withEditorFiles = <A, E>(
  body: (harness: Harness) => Effect.Effect<A, E, EditorFiles | Scripts | FileSystem.FileSystem>,
  initial: CatalogSnapshot = snapshotOf([readMr], [review]),
) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const root = yield* fs.makeTempDirectoryScoped({ prefix: "T-editor-files-" })
    const context = contextAt(root)
    yield* fs.makeDirectory(`${root}/project`, { recursive: true })
    const catalog = yield* SubscriptionRef.make(initial)
    const plugins = yield* SubscriptionRef.make([
      pluginOf("gitlab", "GitLab"),
      pluginOf("scripts", "Scripts"),
    ])
    const fakeCatalog = Layer.succeed(
      Catalog,
      Catalog.of({ changes: SubscriptionRef.changes(catalog) } as unknown as Catalog["Service"]),
    )
    const fakePlugins = Layer.succeed(
      Plugins,
      Plugins.of({ changes: SubscriptionRef.changes(plugins) }),
    )
    const scripts = Scripts.layer.pipe(
      Layer.provide(Layer.merge(Layer.succeed(PluginContext, context), fakeCatalog)),
    )
    const layer = EditorFiles.layer.pipe(
      Layer.provideMerge(scripts),
      Layer.provide(
        Layer.mergeAll(fakeCatalog, fakePlugins, Layer.succeed(PluginContext, context)),
      ),
    )
    return yield* body({
      root,
      scriptsFolder: context.authoredDirectory,
      modulesFolder: `${context.dataDirectory}/modules`,
      catalog,
    }).pipe(Effect.provide(layer))
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer))

/** Waits until `check` holds: what follows a stream is written a moment later. */
const waitFor = <E, R>(check: Effect.Effect<boolean, E, R>) =>
  Effect.gen(function* () {
    for (let attempt = 0; attempt < 80; attempt++) {
      if (yield* check) return
      yield* Effect.sleep("50 millis")
    }
    return yield* Effect.die(new Error("never held"))
  })

const refusal = (exit: Exit.Exit<unknown, Refused>) =>
  Exit.isFailure(exit)
    ? Option.match(Exit.findErrorOption(exit), {
        onNone: () => null,
        onSome: (error) => (isTextKey(error.message) ? error.message.key : null),
      })
    : null

const save = (name: string) =>
  Effect.gen(function* () {
    const scripts = yield* Scripts
    return yield* scripts.save({
      previous: null,
      name,
      file,
      code: "export default async () => ({})\n",
      base: null,
      force: false,
    })
  })

describe("the editors' files", () => {
  it.live(
    "writes daive:actions and a module per plugin with functions, which the runner maps by id",
    () =>
      withEditorFiles(({ modulesFolder, catalog }) =>
        Effect.gen(function* () {
          const editor = yield* EditorFiles
          const fs = yield* FileSystem.FileSystem
          yield* waitFor(
            Effect.map(editor.modules, (modules) => Object.keys(modules).includes("gitlab")),
          )
          assert.deepStrictEqual(yield* editor.modules, {
            actions: `${modulesFolder}/actions.ts`,
            variables: `${modulesFolder}/variables.ts`,
            gitlab: `${modulesFolder}/gitlab.ts`,
          })
          assert.include(yield* fs.readFileString(`${modulesFolder}/actions.ts`), "Agent: {")
          const gitlab = yield* fs.readFileString(`${modulesFolder}/gitlab.ts`)
          assert.include(gitlab, "export const getMergeRequest")
          assert.include(gitlab, "what GitLab lets a script do")
          const listed = yield* editor.scriptModules
          assert.deepStrictEqual(
            listed.map((one) => [
              one.plugin,
              one.name,
              one.specifier,
              one.functions.map((f) => f.name),
            ]),
            [["gitlab", "GitLab", "daive:gitlab", ["getMergeRequest"]]],
          )
          // A run that starts as the catalog changes gets the modules of the catalog as it is.
          yield* SubscriptionRef.set(catalog, snapshotOf([], [review]))
          assert.deepStrictEqual(Object.keys(yield* editor.modules), ["actions", "variables"])
          yield* SubscriptionRef.set(catalog, snapshotOf([readMr], [review]))
          assert.deepStrictEqual(Object.keys(yield* editor.modules), [
            "actions",
            "variables",
            "gitlab",
          ])
          // GitLab gone from the catalog: its module goes, daive:actions stays.
          yield* SubscriptionRef.set(catalog, snapshotOf([], [review]))
          yield* waitFor(Effect.map(fs.exists(`${modulesFolder}/gitlab.ts`), (there) => !there))
          assert.deepStrictEqual(yield* editor.modules, {
            actions: `${modulesFolder}/actions.ts`,
            variables: `${modulesFolder}/variables.ts`,
          })
          assert.deepStrictEqual(yield* editor.scriptModules, [])
        }),
      ),
  )

  it.live(
    "types a script by what the plugins declare: a wrong field, value, source or input is an error",
    () =>
      withEditorFiles(
        ({ scriptsFolder }) =>
          Effect.gen(function* () {
            const editor = yield* EditorFiles
            const fs = yield* FileSystem.FileSystem
            yield* save("ready")
            yield* fs.writeFileString(
              `${scriptsFolder}/ready/script.ts`,
              [
                'import { stores } from "daive:core"',
                'import { getMergeRequest, store } from "daive:gitlab"',
                "",
                "export default async function () {",
                '  const mine = await store.merge_request.rows({ where: { state: "opened", labels: "bug", project: 4 }, source: "synced", limit: 50 })',
                "  const state: string | null | undefined = mine[0]?.data.state",
                "  const labels: ReadonlyArray<string> = mine[0]?.data.labels ?? []",
                '  const known = await store.merge_request.get("7")',
                "  const iid = known?.data.iid",
                "  // @ts-expect-error no such field",
                '  await store.merge_request.rows({ where: { sate: "opened" } })',
                "  // @ts-expect-error a boolean field",
                '  await store.merge_request.count({ where: { draft: "yes" } })',
                "  // @ts-expect-error the id of a project is a number",
                '  await store.merge_request.count({ where: { project: "4" } })',
                "  // @ts-expect-error no such source",
                '  await store.merge_request.rows({ source: "sync" })',
                "  // @ts-expect-error a string id",
                "  await store.merge_request.get(7)",
                "  // @ts-expect-error a state is a string",
                "  const wrong: number | null | undefined = mine[0]?.data.state",
                "  // @ts-expect-error no such source to read again",
                '  await store.refresh("everything")',
                "  // @ts-expect-error it takes no such input",
                "  await getMergeRequest(null, { fresher: true })",
                '  await store.refresh("synced")',
                "  await getMergeRequest(null, { fresh: true })",
                '  const count = await stores.count({ kind: "gitlab.merge_request" })',
                "  return { state, labels, iid, wrong, count }",
                "}",
                "",
              ].join("\n"),
            )
            yield* waitFor(
              Effect.map(editor.modules, (modules) => Object.keys(modules).includes("gitlab")),
            )
            yield* editor.sync
            // As VS Code reads it: the script's own project, with the modules as written.
            const said = yield* Effect.promise(
              () =>
                new Promise<string>((resolve) =>
                  execFile(
                    process.execPath,
                    [TSC, "-p", `${scriptsFolder}/ready/tsconfig.json`],
                    (_error, stdout) => resolve(stdout),
                  ),
                ),
            )
            assert.strictEqual(said, "")
          }),
        snapshotOf(
          [
            {
              ...readMr,
              inputs: [
                { name: "fresh", type: "boolean", label: literal("Fresh"), required: false },
              ],
            },
          ],
          [review],
          [STORE],
        ),
      ),
    30_000,
  )

  it.live("writes no .types in a project with no script", () =>
    withEditorFiles(({ scriptsFolder }) =>
      Effect.gen(function* () {
        const editor = yield* EditorFiles
        const fs = yield* FileSystem.FileSystem
        yield* editor.sync
        assert.isFalse(yield* fs.exists(scriptsFolder))
      }),
    ),
  )

  it.live("writes .types beside the scripts, ignored by git, for VS Code", () =>
    withEditorFiles(({ scriptsFolder, modulesFolder }) =>
      Effect.gen(function* () {
        const editor = yield* EditorFiles
        const fs = yield* FileSystem.FileSystem
        const saved = yield* save("ready")
        const types = `${scriptsFolder}/.types`
        yield* waitFor(fs.exists(`${types}/ready.json`))
        yield* waitFor(
          Effect.map(fs.readFileString(`${types}/ready.json`), (text) =>
            text.includes("daive:gitlab"),
          ),
        )
        assert.deepStrictEqual((yield* fs.readDirectory(types)).toSorted(), [
          ".gitignore",
          "daive.d.ts",
          "ready.input.d.ts",
          "ready.json",
          "script.schema.json",
        ])
        assert.include(yield* fs.readFileString(`${types}/.gitignore`), "*\n")
        const project = JSON.parse(yield* fs.readFileString(`${types}/ready.json`))
        assert.deepStrictEqual(project.compilerOptions.paths, {
          "daive:actions": [`${modulesFolder}/actions.ts`],
          "daive:core": [CORE_FILE],
          "daive:@functions": [FUNCTIONS_FILE],
          "daive:gitlab": [`${modulesFolder}/gitlab.ts`],
          "daive:variables": [`${modulesFolder}/variables.ts`],
        })
        assert.isTrue(existsSync(CORE_FILE))
        assert.isTrue(existsSync(FUNCTIONS_FILE))
        assert.deepStrictEqual(project.include, [
          "../ready/**/*.ts",
          "./ready.input.d.ts",
          "./daive.d.ts",
        ])
        assert.include(
          yield* fs.readFileString(`${types}/ready.input.d.ts`),
          "readonly branch: string",
        )
        assert.include(
          yield* fs.readFileString(`${types}/daive.d.ts`),
          'import("daive:core").Daive',
        )
        const schema = JSON.parse(yield* fs.readFileString(`${types}/script.schema.json`))
        assert.strictEqual(schema.title, "script.json")
        assert.deepStrictEqual(schema.properties.writes, {
          type: "array",
          items: { type: "string" },
        })
        assert.notInclude(schema.required, "writes")
        // What Daive writes for the editors is no part of the script.
        const scripts = yield* Scripts
        assert.strictEqual((yield* scripts.get("ready")).digest, saved.digest)
        assert.deepStrictEqual(
          (yield* scripts.list).map((one) => one.name),
          ["ready"],
        )
        yield* editor.sync
      }),
    ),
  )

  it.live("follows the inputs, and drops the files of a script renamed or deleted", () =>
    withEditorFiles(({ scriptsFolder }) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const scripts = yield* Scripts
        const types = `${scriptsFolder}/.types`
        const saved = yield* save("old")
        yield* waitFor(fs.exists(`${types}/old.input.d.ts`))
        yield* scripts.save({
          previous: "old",
          name: "new",
          file: {
            ...file,
            inputs: [{ name: "count", type: "number", label: { literal: "Count" } }],
          },
          code: "export default async () => ({})\n",
          base: saved.digest,
          force: false,
        })
        yield* waitFor(
          Effect.map(
            fs.readFileString(`${types}/new.input.d.ts`).pipe(Effect.orElseSucceed(() => "")),
            (text) => text.includes("readonly count: number"),
          ),
        )
        yield* waitFor(Effect.map(fs.exists(`${types}/old.json`), (there) => !there))
        assert.isFalse(yield* fs.exists(`${types}/old.input.d.ts`))
        yield* scripts.remove("new")
        yield* waitFor(Effect.map(fs.exists(`${types}/new.json`), (there) => !there))
        assert.isTrue(yield* fs.exists(`${types}/daive.d.ts`))
      }),
    ),
  )

  it.live("gives the web editor every module by specifier, and the script's declarations", () =>
    withEditorFiles(({ scriptsFolder }) =>
      Effect.gen(function* () {
        const editor = yield* EditorFiles
        yield* save("ready")
        yield* waitFor(
          Effect.map(editor.modules, (modules) => Object.keys(modules).includes("gitlab")),
        )
        const types = yield* editor.types("ready")
        assert.deepStrictEqual(
          types.libraries.map((one) => one.specifier),
          ["daive:@functions", "daive:actions", "daive:core", "daive:gitlab", "daive:variables"],
        )
        const core = types.libraries.find((one) => one.specifier === "daive:core")
        assert.strictEqual(core?.path, CORE_FILE)
        assert.include(core?.content ?? "", "export interface Daive")
        assert.deepStrictEqual(
          types.files.map((one) => one.path),
          [
            `${scriptsFolder}/.types/node.d.ts`,
            `${scriptsFolder}/.types/ready.input.d.ts`,
            `${scriptsFolder}/.types/daive.d.ts`,
          ],
        )
        assert.include(types.files[1]?.content ?? "", "readonly branch: string")
        const blank = yield* editor.types(null)
        assert.include(blank.files[1]?.content ?? "", "type Input = {\n}")
        const unknown = yield* Effect.exit(editor.types("nope"))
        assert.strictEqual(refusal(unknown), "scripts.refused.unknown")
      }),
    ),
  )
})
