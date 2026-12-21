import { ME_GRANT, PluginManifest, type ToolResult } from "@daive/sdk/contracts"
import { definePlugin } from "@daive/sdk/plugin"
import { conversation, step } from "@daive/sdk/sandbox"
import { defineServerPlugin } from "@daive/sdk/server"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import { Effect, FileSystem, Layer, Queue, Ref, Stream } from "effect"
import type {
  PluginSource,
  ReloadAsked,
  Reloaded,
  RestartAsked,
} from "../../../src/project/index.ts"
import {
  coreClient,
  DevChannel,
  HeldSessions,
  MemoryPluginLoader,
  Plugins,
  TestApp,
} from "../../../src/testing/index.ts"
import { eventually } from "../../helpers.ts"

/** The plugin of the test: its folder is on disk, its code in memory. */
const ID = "hello"

const sourceOf = (directory: string): PluginSource => ({
  id: ID,
  directory,
  origin: "local",
  packageName: undefined,
  version: undefined,
  manifest: new PluginManifest({
    id: ID,
    name: "Hello",
    description: "A plugin of the test, written by its session.",
    category: "tooling",
  }),
  entries: { server: `${directory}/src/server/index.ts` },
  options: {},
})

const helloOf = () => defineServerPlugin(definePlugin(ID, {}), { layer: Layer.empty })

/** Writes `file` of the plugin, then ends. */
const writesOf = (name: string, file: string) =>
  conversation(name, {
    turns: [[step.writeFile(`plugins/hello/${file}`, "export const x = 2\n"), step.say("Done.")]],
  })

const WRITES = writesOf("writes", "src/server/x.ts")

/** Files of the plugin that no server runs: the command reloads nothing for them. */
const OUTSIDE = [
  writesOf("writes-web", "src/web/x.ts"),
  writesOf("writes-test", "test/helper.ts"),
  writesOf("writes-installed", "node_modules/dep/index.ts"),
]

/**
 * Runs `body` with the folder of a project whose plugin `hello` lies on disk, on an app that
 * runs it from memory (`modules`), watched or not.
 */
const withProject = <A, E, R>(
  watched: boolean,
  body: (
    root: string,
    modules: Ref.Ref<ReadonlyMap<string, unknown>>,
    entry: string,
  ) => Effect.Effect<A, E, R>,
) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const root = yield* fs.realPath(yield* fs.makeTempDirectoryScoped({ prefix: "daive-writes-" }))
    const directory = `${root}/plugins/hello`
    yield* fs.makeDirectory(`${directory}/src/server`, { recursive: true })
    const source = sourceOf(directory)
    const entry = source.entries.server ?? ""
    const modules = Ref.makeUnsafe<ReadonlyMap<string, unknown>>(new Map([[entry, helloOf()]]))
    const asked = yield* Queue.unbounded<ReloadAsked>()
    const told = yield* Queue.unbounded<Reloaded | RestartAsked>()
    return yield* body(root, modules, entry).pipe(
      Effect.provide(
        TestApp({
          plugins: [source],
          conversations: [WRITES, ...OUTSIDE],
          loader: MemoryPluginLoader.layer(modules),
          ...(watched ? { dev: DevChannel.layerTest(asked, told) } : {}),
        }),
      ),
    )
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer))

/**
 * Plays the conversation `name` (`writes` by default) in a session of `root`: the result of its
 * write, and how long the turn took.
 */
const playWrites = (
  root: string,
  whileWriting: Effect.Effect<void, never, Plugins>,
  name = "writes",
  file = "src/server/x.ts",
) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const client = yield* coreClient
    const { id } = yield* (yield* HeldSessions).create({ cwd: root, grant: ME_GRANT })
    // As the `daive` command would: once the file is on disk, the plugin is swapped.
    yield* Effect.gen(function* () {
      yield* eventually(
        fs.exists(`${root}/plugins/hello/${file}`).pipe(Effect.orElseSucceed(() => false)),
        (exists) => exists,
      )
      yield* Effect.sleep("100 millis")
      yield* whileWriting
    }).pipe(Effect.forkChild)
    const started = Date.now()
    yield* client.SendToSession({ id, text: `/conversation ${name}` })
    const entries = yield* client.WatchSession({ id }).pipe(
      Stream.takeUntil(({ event }) => event._tag === "TurnFinished"),
      Stream.runCollect,
    )
    const result = [...entries]
      .map(({ event }) => event)
      .find((event): event is ToolResult => event._tag === "ToolResult")
    return { result, ms: Date.now() - started }
  })

describe("a write of a plugin's file", () => {
  it.live("tells Claude, and the conversation, what came of the swap it started", () =>
    withProject(true, (root) =>
      Effect.gen(function* () {
        const { result } = yield* playWrites(
          root,
          Effect.asVoid((yield* Plugins).reload([{ id: ID, files: ["src/server/x.ts"] }])),
        )
        assert.isDefined(result)
        assert.isFalse(result?.isError)
        assert.match(
          result?.text ?? "",
          /\n\nDaive reloaded the plugin hello with this change in \d+ ms: the running app now uses it \(types are not checked\)\.$/,
        )
        assert.strictEqual(result?.reload?.plugin, ID)
        assert.strictEqual(result?.reload?.name, "Hello")
        assert.strictEqual(result?.reload?.outcome, "reloaded")
        assert.isFalse(result?.reload?.storeChanged)
      }),
    ),
  )

  it.live("tells Claude why its change did not load, in its own words", () =>
    withProject(true, (root, modules, entry) =>
      Effect.gen(function* () {
        const broken = new SyntaxError("Unexpected token")
        broken.stack = `SyntaxError: Unexpected token\n    at ${root}/plugins/hello/src/server/x.ts:1:3`
        yield* Ref.set(modules, new Map([[entry, broken]]))
        const { result } = yield* playWrites(
          root,
          Effect.asVoid((yield* Plugins).reload([{ id: ID, files: ["src/server/x.ts"] }])),
        )
        assert.strictEqual(result?.reload?.outcome, "kept")
        assert.include(
          result?.text ?? "",
          'Daive could not load the plugin hello with this change: "SyntaxError: Unexpected token (src/server/x.ts:1)". The previous version still runs.',
        )
      }),
    ),
  )

  it.live("adds nothing, and waits for nothing, when no command watches the server", () =>
    withProject(false, (root) =>
      Effect.gen(function* () {
        const { result, ms } = yield* playWrites(root, Effect.void)
        assert.isFalse(result?.isError)
        assert.isUndefined(result?.reload)
        assert.notInclude(result?.text ?? "", "Daive")
        assert.isBelow(ms, 2_000)
      }),
    ),
  )

  for (const [name, file] of [
    ["writes-web", "src/web/x.ts"],
    ["writes-test", "test/helper.ts"],
    ["writes-installed", "node_modules/dep/index.ts"],
  ] as const) {
    it.live(`adds nothing, and waits for nothing, for ${file}, which no server runs`, () =>
      withProject(true, (root) =>
        Effect.gen(function* () {
          // A swap of the plugin's server side while it writes is not this write's.
          const { result, ms } = yield* playWrites(
            root,
            Effect.asVoid((yield* Plugins).reload([{ id: ID, files: ["src/server/x.ts"] }])),
            name,
            file,
          )
          assert.isFalse(result?.isError)
          assert.isUndefined(result?.reload)
          assert.notInclude(result?.text ?? "", "Daive")
          assert.isBelow(ms, 2_000)
        }),
      ),
    )
  }
})
