import {
  type ActionDef,
  literal,
  ME_GRANT,
  PluginManifest,
  type TargetRef,
  WORKSPACE_KIND,
} from "@daive/sdk/contracts"
import { definePlugin, defineStore, event, tool } from "@daive/sdk/plugin"
import { conversation, step } from "@daive/sdk/sandbox"
import {
  Catalog,
  defineServerPlugin,
  Events,
  PluginFiles,
  SessionRules,
  SessionTools,
  Store,
} from "@daive/sdk/server"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import {
  Deferred,
  Effect,
  Fiber,
  FileSystem,
  Layer,
  Queue,
  Ref,
  Schedule,
  Schema,
  Stream,
} from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import type {
  PluginSource,
  ReloadAsked,
  Reloaded,
  RestartAsked,
} from "../../../src/project/index.ts"
import { Events as CoreEvents } from "../../../src/server/events/index.ts"
import { PluginGate } from "../../../src/server/platform/index.ts"
import { Launcher } from "../../../src/server/runs/index.ts"
import { SLEEP_TEXTS } from "../../../src/server/sessions/index.ts"
import { StoreReads } from "../../../src/server/store/index.ts"
import {
  coreClient,
  DevChannel,
  HeldSessions,
  MemoryPluginLoader,
  Plugins,
  pluginClient,
  TestApp,
} from "../../../src/testing/index.ts"
import { conversation as conversationOf, eventually } from "../../helpers.ts"
import { SESSION_FOLDER } from "../../sessionFolder.ts"
import { WorkspacePortsAt } from "../workspaces/ports.ts"
import { makeRepo } from "../workspaces/repos.ts"

/** A plugin of the test, held in memory: its code is what the test sets for its entry. */
const ID = "relo"
const DIRECTORY = "/memory/plugins/relo"
const ENTRY = `${DIRECTORY}/src/server/index.ts`

const SOURCE: PluginSource = {
  id: ID,
  directory: DIRECTORY,
  origin: "local",
  packageName: undefined,
  version: undefined,
  manifest: new PluginManifest({
    id: ID,
    name: "Relo",
    description: "A plugin of the test, swapped for a new version as it runs.",
    category: "tooling",
    actionKinds: [ID],
  }),
  entries: { server: ENTRY },
  options: {},
}

const Counted = Schema.Struct({ version: Schema.String, count: Schema.Number })

class ReloRpcs extends RpcGroup.make(
  /** Counts once more in its file; the version that counted. */
  Rpc.make("Count", { success: Counted }),
  /** The version that runs and the count, now, then nothing more. */
  Rpc.make("WatchCount", { success: Counted, stream: true }),
) {}

/** Its tools, the same in every version: what each does is the version's. */
const TOOLS = {
  greet: tool({
    description: "Greets someone.",
    parameters: Schema.Struct({ name: Schema.String }),
  }),
  hold: tool({ description: "Waits for the test.", parameters: Schema.Struct({}) }),
}

/** Its events: what its source tells once a read is written. */
const EVENTS = {
  read: event({ label: literal("Read"), description: "Its source wrote a read." }),
}

/** The plugin, declared once. */
const Relo = definePlugin(ID, { rpcs: ReloRpcs, tools: TOOLS, events: EVENTS })

const CounterV1 = Schema.Struct({ version: Schema.Literal(1), count: Schema.Number })
const CounterV2 = Schema.Struct({
  version: Schema.Literal(2),
  count: Schema.Number,
  note: Schema.String,
})

/** What a call of the tool `hold` waits for: the test's to release. */
const held = { release: Deferred.makeUnsafe<void>(), entered: Deferred.makeUnsafe<void>() }

/** The rows its data source reads, as the outside service holds them. */
const world = { items: ["a", "b"] }

/** `ReadContext.first` of each read of its source, in their order. */
const firsts: Array<boolean> = []

/** What the `applied` of its source waits for once armed, and what a run of its kind waits for. */
const gates = {
  applied: null as { release: Deferred.Deferred<void>; entered: Deferred.Deferred<void> } | null,
  run: { release: Deferred.makeUnsafe<void>(), entered: Deferred.makeUnsafe<void>() },
  /** What the build of its layer waits for, once armed: the swap's hole held open. */
  build: null as { release: Deferred.Deferred<void>; entered: Deferred.Deferred<void> } | null,
}

/** Its one action, `relo:wait`: on nothing, it waits for the test. */
const WAIT: ActionDef = {
  name: "wait",
  label: literal("Wait"),
  description: literal("Waits for the test."),
  inputs: [],
  outputs: [],
  bindings: [],
  effects: "read",
  issues: [],
}

interface Version {
  /** What its tool and its RPCs say they are. */
  readonly name: string
  /** The version of its file `counter.json`: 2 migrates the first. */
  readonly file?: 1 | 2
  /** The field its store keeps for each item: another name is another declaration. */
  readonly field?: string
  /** Its layer fails as it is built. */
  readonly breaks?: boolean
  /** Its layer fails as it is built after its first time. */
  readonly breaksAgain?: boolean
  /** Its layer waits for `gates.build` as it is built, when armed. */
  readonly buildWaits?: boolean
  /** What it says of a call of `CronCreate` in a session that has its tool `greet`. */
  readonly redirects?: string
}

/** The server side of the plugin at `version`, as `defineServerPlugin` exports it. */
const reloOf = (version: Version) => {
  const field = version.field ?? "label"
  const store = defineStore({
    kinds: { item: { id: "string", fields: { [field]: "string" } } },
    sources: { items: { label: literal("Items"), kinds: ["item"] } },
  })
  const counter = Effect.gen(function* () {
    const files = yield* PluginFiles
    if (version.file === 2) {
      const file = yield* files.file("counter.json", {
        schema: CounterV2,
        version: 2,
        empty: { version: 2, count: 0, note: "new" },
        migrations: { 1: (raw) => ({ ...(raw as object), version: 2, note: "migrated" }) },
      })
      return {
        count: Effect.map(
          file.update((value) => ({ ...value, count: value.count + 1 })),
          (value) => value.count,
        ),
        read: Effect.map(file.read, (value) => value.count),
        note: Effect.map(file.read, (value) => value.note),
      }
    }
    const file = yield* files.file("counter.json", {
      schema: CounterV1,
      version: 1,
      empty: { version: 1, count: 0 },
    })
    return {
      count: Effect.map(
        file.update((value) => ({ ...value, count: value.count + 1 })),
        (value) => value.count,
      ),
      read: Effect.map(file.read, (value) => value.count),
      note: Effect.succeed("first"),
    }
  }).pipe(Effect.orDie)

  const Handlers = ReloRpcs.toLayer(
    Effect.gen(function* () {
      const files = yield* counter
      return ReloRpcs.of({
        Count: () => Effect.map(files.count, (count) => ({ version: version.name, count })),
        WatchCount: () =>
          Stream.concat(
            Stream.fromEffect(
              Effect.map(files.read, (count) => ({ version: version.name, count })),
            ),
            Stream.never,
          ),
      })
    }),
  )
  const Tools = Layer.effectDiscard(
    Effect.gen(function* () {
      const tools = yield* SessionTools
      const files = yield* counter
      yield* tools.register(Relo.tools.greet, {
        everywhere: true,
        label: literal("Greet"),
        handler: ({ name }) =>
          Effect.map(files.note, (note) => `${version.name}: hello ${name} (${note})`),
      })
      yield* tools.register(Relo.tools.hold, {
        everywhere: true,
        label: literal("Hold"),
        handler: () =>
          Effect.andThen(
            Deferred.succeed(held.entered, undefined),
            Effect.as(Deferred.await(held.release), "released"),
          ),
      })
    }),
  )
  const Redirects = Layer.effectDiscard(
    Effect.gen(function* () {
      const said = version.redirects
      if (said === undefined) return
      yield* (yield* SessionRules).redirect({
        tools: ["CronCreate"],
        say: (given) => (given.has(Relo.tools.greet.fullName) ? said : null),
      })
    }),
  )
  const Source = Layer.effectDiscard(
    Effect.gen(function* () {
      const events = yield* Events
      const source = yield* (yield* Store).source<Record<string, never>>("items", {
        read: (_params, context) =>
          Effect.sync(() => {
            firsts.push(context.first)
            return {
              full: true,
              rows: { item: world.items.map((id) => ({ id, data: { [field]: id } })) },
            }
          }),
        // Once armed, it waits for the test before it tells the read.
        applied: () =>
          Effect.gen(function* () {
            const waits = gates.applied
            if (waits === null) return
            gates.applied = null
            yield* Deferred.succeed(waits.entered, undefined)
            yield* Deferred.await(waits.release)
            yield* Effect.orDie(events.dispatch(Relo.events.read, { data: {} }))
          }),
      })
      yield* source.open("all", {})
    }),
  )
  const Kind = Layer.effectDiscard(
    Effect.gen(function* () {
      yield* (yield* Catalog).registerActionKind({
        kind: ID,
        label: literal("Relo"),
        definitions: Stream.concat(Stream.make([WAIT]), Stream.never),
        start: () =>
          Effect.andThen(
            Deferred.succeed(gates.run.entered, undefined),
            Deferred.await(gates.run.release),
          ),
      })
    }),
  )
  let built = 0
  const Breaks = Layer.effectDiscard(
    Effect.suspend(() => {
      const waits = version.buildWaits === true ? gates.build : null
      if (waits !== null) {
        gates.build = null
        return Effect.andThen(
          Deferred.succeed(waits.entered, undefined),
          Deferred.await(waits.release),
        )
      }
      built += 1
      return version.breaks === true || (version.breaksAgain === true && built > 1)
        ? Effect.die(new Error(`The layer of ${version.name} breaks.`))
        : Effect.void
    }),
  )
  // Its store is this version's: the handle is declared again with it.
  return defineServerPlugin(
    definePlugin(ID, { rpcs: ReloRpcs, store, tools: TOOLS, events: EVENTS }),
    { layer: Layer.mergeAll(Handlers, Tools, Redirects, Source, Kind, Breaks) },
  )
}

/** Greets Ada, then waits for the next message. */
const GREETS = conversation("greets", {
  turns: [
    [step.callDaive(Relo.tools.greet, { name: "Ada" }), step.say("Done.")],
    [step.callDaive(Relo.tools.greet, { name: "Bob" }), step.say("Done again.")],
  ],
})

/** Calls the tool that waits for the test. */
const HOLDS = conversation("holds", {
  turns: [[step.callDaive(Relo.tools.hold, {}), step.say("Released.")]],
})

/** Reaches for Claude Code's own wake-up, at each turn. */
const WAKES = conversation("wakes", {
  turns: [
    [step.tool({ tool: "CronCreate", input: { cron: "*/5 * * * *" }, result: "Scheduled." })],
    [step.tool({ tool: "CronCreate", input: { cron: "*/5 * * * *" }, result: "Scheduled." })],
  ],
})

/** The app with the plugin at `first`, its code held in `modules`, and the channel given. */
const appWith = (
  modules: Ref.Ref<ReadonlyMap<string, unknown>>,
  dev?: Layer.Layer<DevChannel>,
  home?: string,
) =>
  TestApp({
    plugins: [SOURCE],
    conversations: [GREETS, HOLDS, WAKES],
    loader: MemoryPluginLoader.layer(modules),
    ...(dev === undefined ? {} : { dev }),
    ...(home === undefined ? {} : { home }),
  })

/** Runs `body` on a fresh app whose plugin runs `first`; `set` changes its code. */
const withApp = <A, E, R>(
  first: Version,
  body: (set: (next: Version | Error) => Effect.Effect<void>) => Effect.Effect<A, E, R>,
) => {
  const modules = Ref.makeUnsafe<ReadonlyMap<string, unknown>>(new Map([[ENTRY, reloOf(first)]]))
  const set = (next: Version | Error) =>
    Ref.set(modules, new Map([[ENTRY, next instanceof Error ? next : reloOf(next)]]))
  return body(set).pipe(Effect.provide(appWith(modules)), Effect.scoped)
}

/**
 * As `withApp`, on a home whose person's folder holds the repository `api`, added as a workspace:
 * what a run of the plugin's kind is launched on.
 */
const withWorkspace = <A, E, R>(
  first: Version,
  body: (
    set: (next: Version) => Effect.Effect<void>,
    workspace: TargetRef,
  ) => Effect.Effect<A, E, R>,
) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const root = yield* fs.realPath(yield* fs.makeTempDirectoryScoped({ prefix: "daive-relo-" }))
    yield* fs.makeDirectory(`${root}/home/user-home`, { recursive: true })
    yield* makeRepo(`${root}/home/user-home`, "api").pipe(Effect.provide(WorkspacePortsAt(root)))
    const modules = Ref.makeUnsafe<ReadonlyMap<string, unknown>>(new Map([[ENTRY, reloOf(first)]]))
    const set = (next: Version) => Ref.set(modules, new Map([[ENTRY, reloOf(next)]]))
    return yield* Effect.gen(function* () {
      const { id } = yield* (yield* coreClient).AddWorkspace({ path: "~/api" })
      return yield* body(set, { kind: WORKSPACE_KIND, id })
    }).pipe(Effect.provide(appWith(modules, undefined, `${root}/home`)))
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer))

const stateOf = Effect.gen(function* () {
  const all = yield* (yield* Plugins).list
  return all.find((one) => one.manifest.id === ID)
})

describe("a plugin reloaded", () => {
  it.live("swaps its tools, its RPCs and its file under a session that stays", () =>
    withApp({ name: "one" }, (set) =>
      Effect.gen(function* () {
        const client = yield* coreClient
        const plugin = yield* pluginClient(Relo)
        assert.deepStrictEqual(yield* plugin.Count(), { version: "one", count: 1 })
        // As the web watches it (`reconnecting`): started again once its socket is cut.
        const watching = yield* plugin
          .WatchCount()
          .pipe(
            Stream.retry(Schedule.spaced("20 millis")),
            Stream.take(2),
            Stream.runCollect,
            Effect.forkChild,
          )

        const { id } = yield* (yield* HeldSessions).create({
          cwd: SESSION_FOLDER,
          grant: ME_GRANT,
        })
        yield* client.SendToSession({ id, text: "/conversation greets" })
        const before = yield* conversationOf(client.WatchSession({ id }))
        assert.include(before, 'ToolResult: "one: hello Ada (first)"')

        yield* set({ name: "two" })
        const [swap] = yield* (yield* Plugins).reload([{ id: ID, files: ["src/server/index.ts"] }])
        assert.strictEqual(swap?.outcome, "reloaded")
        assert.strictEqual(swap?.generation, 1)
        assert.isFalse(swap?.storeChanged)
        assert.deepStrictEqual(swap?.files, ["src/server/index.ts"])
        assert.strictEqual((yield* stateOf)?.state, "active")

        // The session was never cut, and its next call reaches the version that runs.
        const session = (yield* (yield* HeldSessions).list).find((one) => one.id === id)
        assert.strictEqual(session?.status, "idle")
        yield* client.SendToSession({ id, text: "again" })
        const after = yield* conversationOf(client.WatchSession({ id }), 2)
        assert.include(after, 'ToolResult: "two: hello Bob (first)"')

        // Its page reconnects to the new version, and its file kept what was counted.
        const seen = yield* Fiber.join(watching)
        assert.deepStrictEqual(
          [...seen],
          [
            { version: "one", count: 1 },
            { version: "two", count: 1 },
          ],
        )
        assert.deepStrictEqual(yield* plugin.Count(), { version: "two", count: 2 })
      }),
    ),
  )

  it.live("adds its redirect after the core's, until its new version has none", () =>
    withApp({ name: "one", redirects: "Relo says no." }, (set) =>
      Effect.gen(function* () {
        const client = yield* coreClient
        const { id } = yield* (yield* HeldSessions).create({
          cwd: SESSION_FOLDER,
          grant: ME_GRANT,
        })
        yield* client.SendToSession({ id, text: "/conversation wakes" })
        const before = yield* conversationOf(client.WatchSession({ id }))
        assert.include(before, `ToolResult: ${SLEEP_TEXTS.redirected} Relo says no.`)

        yield* set({ name: "two" })
        const [swap] = yield* (yield* Plugins).reload([{ id: ID, files: ["src/server/index.ts"] }])
        assert.strictEqual(swap?.outcome, "reloaded")
        yield* client.SendToSession({ id, text: "again" })
        const after = yield* conversationOf(client.WatchSession({ id }), 2)
        assert.strictEqual(after.filter((line) => line.includes("Relo says no.")).length, 1)
        assert.strictEqual(after.at(-2), `ToolResult: ${SLEEP_TEXTS.redirected}`)
      }),
    ),
  )

  it.live("keeps its previous version when the new one does not import", () =>
    withApp({ name: "one" }, (set) =>
      Effect.gen(function* () {
        const plugin = yield* pluginClient(Relo)
        assert.strictEqual((yield* plugin.Count()).version, "one")
        const broken = new SyntaxError("Unexpected token")
        broken.stack = `SyntaxError: Unexpected token\n    at ${DIRECTORY}/src/server/sync.ts:88:3`
        yield* set(broken)
        const [swap] = yield* (yield* Plugins).reload([{ id: ID, files: ["src/server/sync.ts"] }])
        assert.strictEqual(swap?.outcome, "kept")
        assert.strictEqual(swap?.error, "SyntaxError: Unexpected token (src/server/sync.ts:88)")
        assert.strictEqual(swap?.generation, 0)
        assert.strictEqual((yield* stateOf)?.state, "active")
        assert.deepStrictEqual(yield* plugin.Count(), { version: "one", count: 2 })
      }),
    ),
  )

  it.live("builds its previous version again when its new layer breaks", () =>
    withApp({ name: "one" }, (set) =>
      Effect.gen(function* () {
        const plugin = yield* pluginClient(Relo)
        assert.deepStrictEqual(yield* plugin.Count(), { version: "one", count: 1 })
        yield* set({ name: "two", breaks: true })
        const [kept] = yield* (yield* Plugins).reload([{ id: ID, files: ["src/server/index.ts"] }])
        assert.strictEqual(kept?.outcome, "kept")
        assert.include(kept?.error ?? "", "The layer of two breaks.")
        assert.strictEqual(kept?.generation, 0)
        const row = yield* stateOf
        assert.strictEqual(row?.state, "active")
        assert.strictEqual(row?.reload?.outcome, "kept")
        assert.isTrue(row?.reloadable)
        // Its previous version answers again, its file opened again as it was.
        const again = yield* pluginClient(Relo)
        assert.deepStrictEqual(yield* again.Count(), { version: "one", count: 2 })
      }),
    ),
  )

  it.live(
    "is failed when neither its new layer nor its previous one builds, until it is fixed",
    () =>
      withApp({ name: "one", breaksAgain: true }, (set) =>
        Effect.gen(function* () {
          const plugins = yield* Plugins
          yield* set({ name: "two", breaks: true })
          const [failed] = yield* plugins.reload([{ id: ID, files: ["src/server/index.ts"] }])
          assert.strictEqual(failed?.outcome, "failed")
          assert.include(failed?.error ?? "", "The layer of two breaks.")
          assert.strictEqual((yield* stateOf)?.state, "failed")
          yield* set({ name: "three" })
          const [fixed] = yield* plugins.reload([{ id: ID, files: ["src/server/index.ts"] }])
          assert.strictEqual(fixed?.outcome, "reloaded")
          assert.strictEqual((yield* stateOf)?.state, "active")
          const plugin = yield* pluginClient(Relo)
          assert.strictEqual((yield* plugin.Count()).version, "three")
        }),
      ),
  )

  it.live("opens its file again with the spec of its new version", () =>
    withApp({ name: "one" }, (set) =>
      Effect.gen(function* () {
        const plugin = yield* pluginClient(Relo)
        assert.strictEqual((yield* plugin.Count()).count, 1)
        yield* set({ name: "two", file: 2 })
        const [swap] = yield* (yield* Plugins).reload([{ id: ID, files: ["src/server/index.ts"] }])
        assert.strictEqual(swap?.outcome, "reloaded")
        const again = yield* pluginClient(Relo)
        assert.deepStrictEqual(yield* again.Count(), { version: "two", count: 2 })
      }),
    ),
  )

  it.live("keeps its rows when its store is the same, and says when it changed", () =>
    Effect.suspend(() => {
      firsts.length = 0
      return withApp({ name: "one" }, (set) =>
        Effect.gen(function* () {
          const reads = yield* StoreReads
          const rows = eventually(
            Effect.orDie(reads.rows({ kind: `${ID}.item` })),
            (found) => found.length === 2,
          )
          assert.strictEqual((yield* rows).length, 2)
          assert.deepStrictEqual(firsts, [true])
          yield* set({ name: "two" })
          const [same] = yield* (yield* Plugins).reload([
            { id: ID, files: ["src/server/index.ts"] },
          ])
          assert.isFalse(same?.storeChanged)
          // Nothing was emptied: the rows are there before any read.
          assert.strictEqual((yield* Effect.orDie(reads.rows({ kind: `${ID}.item` }))).length, 2)
          // The new version's read of the same instance is not its first: it tells what changed.
          yield* eventually(
            Effect.sync(() => firsts.length),
            (count) => count >= 2,
          )
          assert.deepStrictEqual(firsts.slice(0, 2), [true, false])
          yield* set({ name: "three", field: "title" })
          const [changed] = yield* (yield* Plugins).reload([
            { id: ID, files: ["src/server/index.ts"] },
          ])
          assert.isTrue(changed?.storeChanged)
          const reread = yield* eventually(
            Effect.orDie(reads.rows({ kind: `${ID}.item` })),
            (found) => found.length === 2 && found.every((row) => "title" in row.data),
          )
          assert.isTrue(reread.every((row) => "title" in row.data))
        }),
      )
    }),
  )

  it.live("tells what its source wrote before the swap, once it is swapped", () =>
    Effect.gen(function* () {
      const waits = { release: yield* Deferred.make<void>(), entered: yield* Deferred.make<void>() }
      gates.applied = waits
      return yield* withApp({ name: "one" }, (set) =>
        Effect.gen(function* () {
          // Its first read is written, and its telling waits.
          yield* Deferred.await(waits.entered)
          yield* set({ name: "two" })
          const swapping = yield* (yield* Plugins)
            .reload([{ id: ID, files: ["src/server/index.ts"] }])
            .pipe(Effect.forkChild)
          yield* Effect.sleep("50 millis")
          // The swap waits for the telling to end before it stops the source.
          assert.isUndefined(swapping.pollUnsafe())
          yield* Deferred.succeed(waits.release, undefined)
          const [swap] = yield* Fiber.join(swapping)
          assert.strictEqual(swap?.outcome, "reloaded")
          const told = yield* (yield* CoreEvents).view({ names: [`${ID}.read`] })
          assert.strictEqual(told.events.length, 1)
        }),
      )
    }),
  )

  it.live("holds its swap while a call of its tool runs, and makes it once the call ended", () =>
    withApp({ name: "one" }, (set) =>
      Effect.gen(function* () {
        const client = yield* coreClient
        const { id } = yield* (yield* HeldSessions).create({
          cwd: SESSION_FOLDER,
          grant: ME_GRANT,
        })
        held.release = yield* Deferred.make<void>()
        held.entered = yield* Deferred.make<void>()
        yield* client.SendToSession({ id, text: "/conversation holds" })
        yield* Deferred.await(held.entered)
        yield* set({ name: "two" })
        const plugins = yield* Plugins
        const later = yield* plugins.swaps.pipe(
          Stream.filter((swap) => swap.by === "held"),
          Stream.runHead,
          Effect.forkChild,
        )
        yield* Effect.sleep("10 millis")
        const [swap] = yield* plugins.reload([{ id: ID, files: ["src/server/index.ts"] }])
        assert.strictEqual(swap?.outcome, "held")
        assert.deepStrictEqual(
          swap?.busy.map((busy) => [busy.kind, busy.label]),
          [["call", "relo_hold"]],
        )
        assert.strictEqual((yield* stateOf)?.reload?.outcome, "held")
        // A second save while it waits adds its file to the swap that waits.
        const [again] = yield* plugins.reload([{ id: ID, files: ["src/server/other.ts"] }])
        assert.strictEqual(again?.outcome, "held")
        // The old version ends its call, then the swap goes by itself.
        yield* Deferred.succeed(held.release, undefined)
        const said = yield* conversationOf(client.WatchSession({ id }))
        assert.include(said, 'ToolResult: "released"')
        const done = yield* Fiber.join(later)
        assert.strictEqual(done._tag, "Some")
        if (done._tag !== "Some") return
        assert.strictEqual(done.value.outcome, "reloaded")
        assert.deepStrictEqual(done.value.files, ["src/server/index.ts", "src/server/other.ts"])
        assert.strictEqual((yield* stateOf)?.reload?.outcome, "reloaded")
        const plugin = yield* pluginClient(Relo)
        assert.strictEqual((yield* plugin.Count()).version, "two")
      }),
    ),
  )

  it.live("holds its swap while a run of its kind is under way, and makes it once it ended", () =>
    withWorkspace({ name: "one" }, (set, workspace) =>
      Effect.gen(function* () {
        gates.run = { release: yield* Deferred.make<void>(), entered: yield* Deferred.make<void>() }
        const run = yield* (yield* Launcher).launchByTrigger(ID, {
          trigger: "test",
          subject: { kind: ID, name: "wait" },
          targets: [workspace],
        })
        yield* Deferred.await(gates.run.entered)
        yield* set({ name: "two" })
        const plugins = yield* Plugins
        const later = yield* plugins.swaps.pipe(
          Stream.filter((swap) => swap.by === "held"),
          Stream.runHead,
          Effect.forkChild,
        )
        yield* Effect.sleep("10 millis")
        const [swap] = yield* plugins.reload([{ id: ID, files: ["src/server/index.ts"] }])
        assert.strictEqual(swap?.outcome, "held")
        assert.deepStrictEqual(
          swap?.busy.map((busy) => [busy.kind, busy.href]),
          [["run", `/runs/${run.id}`]],
        )
        // Its body ends, then the swap goes by itself.
        yield* Deferred.succeed(gates.run.release, undefined)
        const done = yield* Fiber.join(later)
        assert.strictEqual(done._tag, "Some")
        if (done._tag !== "Some") return
        assert.strictEqual(done.value.outcome, "reloaded")
        const plugin = yield* pluginClient(Relo)
        assert.strictEqual((yield* plugin.Count()).version, "two")
      }),
    ),
  )

  it.live("launches what a plugin's trigger fires while its kind is swapped, once it is back", () =>
    withWorkspace({ name: "one" }, (set, workspace) =>
      Effect.gen(function* () {
        const build = {
          release: yield* Deferred.make<void>(),
          entered: yield* Deferred.make<void>(),
        }
        gates.build = build
        gates.run = { release: yield* Deferred.make<void>(), entered: yield* Deferred.make<void>() }
        yield* set({ name: "two", buildWaits: true })
        const swapping = yield* (yield* Plugins)
          .reload([{ id: ID, files: ["src/server/index.ts"] }])
          .pipe(Effect.forkChild)
        // The old version is closed, and the new one is not built yet.
        yield* Deferred.await(build.entered)
        const launching = yield* (yield* Launcher)
          .launchByTrigger(ID, {
            trigger: "test",
            subject: { kind: ID, name: "wait" },
            targets: [workspace],
          })
          .pipe(Effect.forkChild)
        // Longer than a launch takes to plan (its workspace looked at again), shorter than the 5 s
        // it waits for a swap: a launch that did not wait would be under way by now.
        yield* Effect.sleep("1 second")
        assert.isUndefined(launching.pollUnsafe())
        yield* Deferred.succeed(build.release, undefined)
        const [swap] = yield* Fiber.join(swapping)
        assert.strictEqual(swap?.outcome, "reloaded")
        // Launched on the kind of the new version, not refused for a kind it did not find.
        const run = yield* Fiber.join(launching)
        assert.strictEqual(run.subject.kind, ID)
        yield* Deferred.await(gates.run.entered)
        yield* Deferred.succeed(gates.run.release, undefined)
      }),
    ),
  )

  it.live("holds what reads its store while it is swapped, and lets it in after", () =>
    withApp({ name: "one" }, () =>
      Effect.gen(function* () {
        const gate = yield* PluginGate
        const reads = yield* StoreReads
        yield* eventually(
          Effect.orDie(reads.rows({ kind: `${ID}.item` })),
          (found) => found.length === 2,
        )
        assert.strictEqual((yield* gate.close(ID))._tag, "Closed")
        const reading = yield* reads.rows({ kind: `${ID}.item` }).pipe(Effect.forkChild)
        yield* Effect.sleep("50 millis")
        assert.isUndefined(reading.pollUnsafe())
        yield* gate.reopen(ID)
        assert.strictEqual((yield* Fiber.join(reading)).length, 2)
      }),
    ),
  )
})

describe("a watched server", () => {
  it.live("reloads what its command asks, and answers with the line it prints", () =>
    Effect.gen(function* () {
      const modules = Ref.makeUnsafe<ReadonlyMap<string, unknown>>(
        new Map([[ENTRY, reloOf({ name: "one" })]]),
      )
      const asked = yield* Queue.unbounded<ReloadAsked>()
      const told = yield* Queue.unbounded<Reloaded | RestartAsked>()
      yield* Effect.gen(function* () {
        yield* Ref.set(modules, new Map([[ENTRY, reloOf({ name: "two" })]]))
        yield* Queue.offer(asked, {
          v: 1,
          type: "reload",
          id: 7,
          plugins: [{ id: ID, files: ["src/server/index.ts"] }],
        })
        const answer = yield* Queue.take(told)
        assert.strictEqual(answer.type, "reloaded")
        if (answer.type !== "reloaded") return
        assert.strictEqual(answer.id, 7)
        assert.strictEqual(answer.outcomes[0]?.outcome, "reloaded")
        assert.match(
          answer.outcomes[0]?.line ?? "",
          /^relo reloaded in \d+ ms \(src\/server\/index\.ts\)\.$/,
        )
        const plugin = yield* pluginClient(Relo)
        assert.strictEqual((yield* plugin.Count()).version, "two")
      }).pipe(Effect.provide(appWith(modules, DevChannel.layerTest(asked, told))), Effect.scoped)
    }),
  )
  it.live("reloads a plugin on my Reload, tells its command unasked, and restarts when I ask", () =>
    Effect.gen(function* () {
      const modules = Ref.makeUnsafe<ReadonlyMap<string, unknown>>(
        new Map([[ENTRY, reloOf({ name: "one" })]]),
      )
      const asked = yield* Queue.unbounded<ReloadAsked>()
      const told = yield* Queue.unbounded<Reloaded | RestartAsked>()
      yield* Effect.gen(function* () {
        const client = yield* coreClient
        assert.isTrue((yield* client.ListAppInfo()).watched)
        yield* Ref.set(modules, new Map([[ENTRY, reloOf({ name: "two" })]]))
        const reload = yield* client.ReloadPlugin({ id: ID })
        assert.strictEqual(reload.outcome, "reloaded")
        assert.strictEqual(reload.generation, 1)
        const unasked = yield* Queue.take(told)
        assert.strictEqual(unasked.type, "reloaded")
        if (unasked.type !== "reloaded") return
        assert.isNull(unasked.id)
        assert.match(unasked.outcomes[0]?.line ?? "", /^relo reloaded in \d+ ms\.$/)
        const refused = yield* Effect.flip(client.ReloadPlugin({ id: "nobody" }))
        assert.strictEqual(refused._tag, "Refused")
        yield* client.RestartDaive()
        const restart = yield* Queue.take(told)
        assert.strictEqual(restart.type, "restart")
      }).pipe(Effect.provide(appWith(modules, DevChannel.layerTest(asked, told))), Effect.scoped)
    }),
  )

  it.live("refuses Restart and is not watched when no command watches it", () =>
    withApp({ name: "one" }, () =>
      Effect.gen(function* () {
        const client = yield* coreClient
        assert.isNotTrue((yield* client.ListAppInfo()).watched)
        const refused = yield* Effect.flip(client.RestartDaive())
        assert.strictEqual(refused._tag, "Refused")
      }),
    ),
  )
})
