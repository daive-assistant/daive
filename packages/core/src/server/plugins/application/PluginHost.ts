import { relative, sep } from "node:path"
import {
  EventDeclaration,
  FALLBACK_CATEGORY,
  literal,
  NoticeKind,
  Plugin,
  PluginReload,
  PluginsMessages,
  Refused,
  SettingsField,
  type Text,
} from "@daive/sdk/contracts"
import { isLiteral } from "@daive/sdk/i18n"
import { StoreSpec } from "@daive/sdk/plugin"
import { Plugins as PluginsFacet, type ServerPlugin } from "@daive/sdk/server"
import {
  Cause,
  Clock,
  Context,
  Deferred,
  Duration,
  Effect,
  Exit,
  Fiber,
  Layer,
  Option,
  Predicate,
  PubSub,
  Schema,
  Scope,
  Semaphore,
  Stream,
  SubscriptionRef,
} from "effect"
import { type HttpServerRequest, HttpServerResponse } from "effect/http"
import { RpcSerialization, RpcServer } from "effect/rpc"
import { distinctSources, type PluginSource, type SwapOutcome } from "../../../project/index.ts"
import { type Busy, Home, PluginGate, Redactor } from "../../platform/index.ts"
import { errorLineOf } from "../domain/errorLine.ts"
import { loadOrder } from "../domain/loadOrder.ts"
import {
  type PluginDeclarations,
  PluginEnvFactory,
  type PluginIdentity,
} from "../ports/PluginEnvFactory.ts"
import { PluginLoader } from "../ports/PluginLoader.ts"
import { PLUGINS_FILE_NAME, PLUGINS_FILE_SPEC } from "./pluginsFile.ts"

/** The annotation that says which plugin a log line is of. */
export const PLUGIN_LOG_KEY = "plugin"

/**
 * How long one plugin's server side may take to load: the import of its entry, its layer and its
 * RPC endpoint, then the close of its scope when that failed. Past it the plugin is failed, what it
 * still does is interrupted and left to end on its own, and the next plugin loads. A synchronous
 * loop in its code is out of reach: it holds the server's one thread, and nothing cuts it.
 */
export const LOAD_TIMEOUT = Duration.seconds(30)

/** What answers a WebSocket opened on a plugin's RPCs. */
export type RpcEndpoint = Effect.Effect<
  HttpServerResponse.HttpServerResponse,
  never,
  Scope.Scope | HttpServerRequest.HttpServerRequest
>

/** How long an error of a plugin's code may be, as a swap tells it. */
const ERROR_LIMIT = 300

/** How many of the files of a swap its plugin's row keeps: the last. */
const FILES_SHOWN = 5

/** A swap as the plugin's row tells it: `null` for a restart, which the row never shows. */
const reloadOf = (swap: Swap): PluginReload | null =>
  swap.outcome === "restart"
    ? null
    : new PluginReload({
        generation: swap.generation,
        outcome: swap.outcome,
        at: swap.startedAt,
        ms: swap.ms,
        files: swap.files.slice(-FILES_SHOWN),
        error: swap.error,
        busy: swap.busy,
        storeChanged: swap.storeChanged,
      })

/** A plugin whose server side runs, as its layer built it. */
interface Built {
  /** What its layer gives, which the plugins that depend on it, or use it, find in theirs. */
  readonly provides: Context.Context<never>
  readonly rpc: RpcEndpoint | null
  /** What of its store's declaration decides how its rows are kept; `null` when it has none. */
  readonly store: string | null
  /** The server side it was built from, kept to build it again; `null` when it has none. */
  readonly imported: Imported | null
}

/** A plugin whose server side runs. */
interface Loaded extends Built {
  /** What it holds, closed when it is unloaded. */
  readonly scope: Scope.Closeable
  /** Done when it is unloaded: cuts the RPC sockets of its pages. */
  readonly ended: Deferred.Deferred<void>
}

/** A server side imported, checked, not built yet. */
interface Imported {
  readonly side: Partial<ServerPlugin>
  // biome-ignore lint/suspicious/noExplicitAny: a plugin's layer, of what it is given
  readonly layer: Layer.Layer<any, any, any>
  readonly declarations: PluginDeclarations
}

/**
 * Who asked for a swap: a change of its files the `daive` command saw, my Reload on the Plugins
 * page, or the swap held while something of it ran, done once that ended.
 */
export type SwapAsker = "change" | "person" | "held"

/** What came of one plugin's swap for its sources as they are (`Plugins.reload`). */
export interface Swap {
  readonly plugin: string
  readonly outcome: SwapOutcome
  /**
   * Why a restart: the loader cannot renew, other plugins depend on it or use it, or the memory
   * of past versions (`app/DevReloads.ts`).
   */
  readonly reason: "notRenewable" | "dependents" | "memory" | null
  readonly by: SwapAsker
  readonly startedAt: number
  /** How long it took, `null` when nothing was swapped. */
  readonly ms: number | null
  /** The files that changed, from its folder. */
  readonly files: ReadonlyArray<string>
  /** Why its new code did not load: one line (`errorLineOf`), scrubbed, 300 characters at most. */
  readonly error: string | null
  /** What of it ran and kept it from being swapped. */
  readonly busy: ReadonlyArray<Busy>
  /** Whether its store's declaration changed: its rows were emptied, to be read again in full. */
  readonly storeChanged: boolean
  /** The generation of the code that runs: 0 as started. */
  readonly generation: number
  /** The plugins that depend on it or use it, when that is why it restarts. */
  readonly dependents: ReadonlyArray<string>
}

const messageOf = (cause: Cause.Cause<unknown>): Text => {
  const error = Cause.squash(cause)
  // A refusal already says it as a Text; anything else is what the code said, as data.
  if (Schema.is(Refused)(error)) return error.message
  return literal(
    Predicate.hasProperty(error, "message") && typeof error.message === "string"
      ? error.message
      : Cause.pretty(cause),
  )
}

/** What a log says of `cause`: a refusal by its `Text`, which the error's own rendering hides. */
const loggedOf = (cause: Cause.Cause<unknown>): unknown => {
  const error = Cause.squash(cause)
  return Schema.is(Refused)(error) ? error.message : cause
}

/**
 * `memoMap`, telling `failed` each failure of a layer it builds as it happens: before that layer
 * closes what it holds, which may never end. Only an interruption is not told.
 */
const tellingFailures = (
  memoMap: Layer.MemoMap,
  failed: (cause: Cause.Cause<unknown>) => void,
): Layer.MemoMap => {
  const telling: Layer.MemoMap = {
    "~effect/Layer/MemoMap": "~effect/Layer/MemoMap",
    get: (layer, scope) => memoMap.get(layer, scope),
    getOrElseMemoize: (layer, scope, build) =>
      memoMap.getOrElseMemoize(layer, scope, (_, scope) =>
        build(telling, scope).pipe(
          Effect.onError((cause) =>
            Effect.sync(() => {
              if (!Cause.hasInterruptsOnly(cause)) failed(cause)
            }),
          ),
        ),
      ),
  }
  return telling
}

const Declarations = Schema.Struct({
  settings: Schema.optionalKey(Schema.Array(SettingsField)),
  notices: Schema.optionalKey(Schema.Array(NoticeKind)),
  events: Schema.optionalKey(Schema.Array(EventDeclaration)),
  store: Schema.optionalKey(StoreSpec),
  tools: Schema.optionalKey(Schema.Array(Schema.String)),
})

/** The keys of `Declarations`: what a server side declares as data. */
const DECLARED = ["settings", "notices", "events", "store", "tools"] as const

/**
 * What the server side `side` declares, checked: a malformed declaration fails the load with why,
 * naming the entry (`named`) as its plugin's author knows it. What each declaration means (a name
 * that is one, a store whose kinds hold together) is judged by who puts it in place.
 */
const declarationsOf = (named: string, side: Partial<ServerPlugin>) =>
  Schema.decodeUnknownEffect(Declarations)(
    Object.fromEntries(
      DECLARED.flatMap((key) => (side[key] === undefined ? [] : [[key, side[key]]])),
    ),
  ).pipe(
    Effect.map(
      ({ settings = [], notices = [], events = [], store, tools = [] }): PluginDeclarations => ({
        settings,
        notices,
        events,
        store: store ?? null,
        tools,
      }),
    ),
    Effect.mapError((error) => new Error(`${named} declares something wrong: ${error.message}`)),
    Effect.orDie,
  )

/**
 * The plugins of the project, and the server side of each, loaded from its source.
 *
 * Every plugin the project lists is loaded when the app starts, in an order where each comes after
 * the plugins it needs (`dependencies`) and the listed ones it uses (`uses`). Its layer is built in
 * a scope of its own, closed with the app, with what the core gives every plugin
 * (`PluginEnvFactory`), the `Plugins` facet, and what the plugins it needs or uses give. A plugin
 * that cannot be loaded, or not within `LOAD_TIMEOUT`, is `failed`, with why; so is one that needs
 * it. One I turned off (`setEnabled`, kept in `plugins.json` of the home) is `off`: none of its code
 * is imported, and nothing it declares is in place; so is one that needs it.
 */
export class Plugins extends Context.Service<
  Plugins,
  {
    /** Every plugin, by name, now. */
    readonly list: Effect.Effect<ReadonlyArray<Plugin>>
    /** Every plugin, by name, at once and then on every change. */
    readonly changes: Stream.Stream<ReadonlyArray<Plugin>>
    /**
     * What answers the RPCs of the plugin `id`, if it is loaded and has some: once a swap of it
     * under way ended, so that a page that reconnects reaches its new version.
     */
    readonly rpcOf: (id: string) => Effect.Effect<RpcEndpoint | null>
    /**
     * Swaps the server side of each of `asked` for its sources as they are, in load order, one
     * swap at a time: its new code imported first (a module that does not import leaves the
     * previous version running: `kept`), then the previous version closed and the new one built
     * (`failed` when that breaks). What cannot be swapped asks for a restart, and says why.
     */
    readonly reload: (
      asked: ReadonlyArray<{ readonly id: string; readonly files: ReadonlyArray<string> }>,
      by?: SwapAsker,
    ) => Effect.Effect<ReadonlyArray<Swap>>
    /**
     * My Reload of the plugin `id`: swapped as a save swaps it, what came of it. Refused when this
     * server cannot swap a plugin (nobody watches it), when `id` is not one of the project's own
     * with a server side, or when other plugins use it.
     */
    readonly reloadOne: (id: string) => Effect.Effect<PluginReload, Refused>
    /**
     * Turns the plugin `id` on or off, now and at each start, and settles once it is so: what it
     * keeps stays on disk. Every plugin that needs or uses it, through others too, holds what it
     * gave: each is unloaded with it, then loaded again on what runs now, or `off` when one it
     * needs is. Refused, nothing changed, when the project does not list `id`, or while something
     * of one of them runs.
     */
    readonly setEnabled: (id: string, enabled: boolean) => Effect.Effect<void, Refused>
    /**
     * Every swap as it ends, those held and done later included. While something of a plugin
     * runs, its swap is `held`: it goes by itself once that ends, and a new batch for it adds its
     * files.
     */
    readonly swaps: Stream.Stream<Swap>
    /** The plugins being swapped, by id: at once, then on every change. */
    readonly swapping: Stream.Stream<ReadonlySet<string>>
  }
>()("@daive/core/server/plugins/Plugins") {
  /**
   * The plugins of `sources`, each known by its manifest's id and read from its own folder. The
   * list is taken as it is: a new plugin needs its dependencies installed, and a restart.
   */
  static readonly layer = (sources: ReadonlyArray<PluginSource>) =>
    Layer.effect(
      Plugins,
      Effect.gen(function* () {
        const loader = yield* PluginLoader
        const factory = yield* PluginEnvFactory
        const gate = yield* PluginGate
        const redactor = yield* Redactor
        const file = yield* (yield* Home).file(PLUGINS_FILE_NAME, PLUGINS_FILE_SPEC)
        const layerScope = yield* Effect.scope
        const serialization = yield* Layer.build(RpcSerialization.layerJson)
        // Whoever lists the plugins refuses two under one id; a list that still holds two is a
        // defect, never one plugin silently standing for the other.
        const found = new Map<string, PluginIdentity>()
        for (const { id, directory, manifest, entries, options } of yield* Effect.orDie(
          distinctSources(sources),
        )) {
          // Listed all the same, under the fallback category: its author is told.
          if (manifest.category === undefined) {
            yield* Effect.logWarning("A plugin's manifest names no category").pipe(
              Effect.annotateLogs({ [PLUGIN_LOG_KEY]: id, category: FALLBACK_CATEGORY }),
            )
          }
          found.set(id, { manifest, directory, entries, options })
        }

        const loaded = new Map<string, Loaded>()
        const failures = new Map<string, Text>()
        /** The plugins I turned off, by id. */
        const off = new Set((yield* file.read).off)
        /** Those I left on that need one that is off, with which. */
        const blocked = new Map<string, Text>()
        /** Whether nothing of `id` is to run now. */
        const isOff = (id: string) => off.has(id) || blocked.has(id)
        const plugins = yield* SubscriptionRef.make<ReadonlyArray<Plugin>>([])
        /** The plugins being swapped now: their RPCs wait for the swap's end. */
        const swapping = yield* SubscriptionRef.make<ReadonlySet<string>>(new Set())
        /** One swap at a time, for the whole host. */
        const swapLock = yield* Semaphore.make(1)
        const swapped = yield* PubSub.unbounded<Swap>()
        /** The generation of the code each plugin runs, and the last one each was renewed to. */
        const running = new Map<string, number>()
        const renewed = new Map<string, number>()
        /** The last swap of each plugin, as its row tells it. */
        const lastReload = new Map<string, PluginReload>()
        /** The swaps held while something of their plugin runs: the files they have to take. */
        const held = new Map<string, ReadonlyArray<string>>()
        /** The plugins whose held swap a fiber waits to make. */
        const waiting = new Set<string>()

        /** Whether a save of the server side of `plugin` swaps it in place. */
        const reloadableOf = (plugin: Pick<PluginIdentity, "directory" | "entries">) =>
          loader.renew !== null && plugin.entries.server !== undefined
            ? loader.renews(plugin.directory)
            : false

        const publish = Effect.suspend(() =>
          SubscriptionRef.set(
            plugins,
            [...found.values()]
              .toSorted((a, b) => a.manifest.name.localeCompare(b.manifest.name))
              .map(
                ({ manifest, entries, directory }) =>
                  new Plugin({
                    manifest,
                    state: loaded.has(manifest.id)
                      ? "active"
                      : isOff(manifest.id)
                        ? "off"
                        : "failed",
                    enabled: !off.has(manifest.id),
                    error: off.has(manifest.id)
                      ? null
                      : (blocked.get(manifest.id) ?? failures.get(manifest.id) ?? null),
                    // The sides its source has a file for: nothing is looked for in its folder.
                    server: entries.server !== undefined,
                    web: entries.web !== undefined,
                    reloadable: reloadableOf({ directory, entries }),
                    reload: lastReload.get(manifest.id) ?? null,
                  }),
              ),
          ),
        )

        /**
         * Imports the server side of `plugin` from `entry` and checks it: its default export made
         * with `defineServerPlugin`, and what it declares as data.
         */
        const importOf = (plugin: PluginIdentity, entry: string) =>
          Effect.gen(function* () {
            const exported = yield* loader.load(entry)
            const side: Partial<ServerPlugin> = Predicate.isObject(exported) ? exported : {}
            if (side.layer === undefined) {
              // Named from the plugin's folder, as its author wrote it (`src/server/index.ts`).
              return yield* Effect.die(
                new Error(
                  `${relative(plugin.directory, entry)} has no default export made with defineServerPlugin, or it gives no layer.`,
                ),
              )
            }
            // Its handle's id, as `definePlugin` was given it: one written for another plugin, or
            // mistyped, would read settings and serve RPCs under a name nobody else uses.
            if (side.id !== plugin.manifest.id) {
              return yield* new Refused({
                message: PluginsMessages.text("sideDeclaredFor", {
                  side: "server",
                  declared: String(side.id),
                  manifest: plugin.manifest.id,
                }),
              })
            }
            const declarations = yield* declarationsOf(relative(plugin.directory, entry), side)
            return { side, layer: side.layer, declarations } satisfies Imported
          })

        /**
         * Builds the server side `imported` of `plugin` in `scope` with the table `memoMap`,
         * telling `failed` how its layer fails.
         */
        const build = (
          plugin: PluginIdentity,
          imported: Imported,
          scope: Scope.Scope,
          memoMap: Layer.MemoMap,
          failed: (cause: Cause.Cause<unknown>) => void,
        ) =>
          Effect.gen(function* () {
            const { id } = plugin.manifest
            const { side, layer, declarations } = imported
            const own = Context.add(
              yield* factory.make(plugin, scope, declarations),
              PluginsFacet,
              { changes: SubscriptionRef.changes(plugins) },
            )
            // What the plugins it needs give, and what those it uses give when they run.
            const env = [...(plugin.manifest.dependencies ?? []), ...(plugin.manifest.uses ?? [])]
              .map((other) => loaded.get(other)?.provides ?? Context.empty())
              .reduce<Context.Context<never>>(
                (env, provided) => Context.merge(env, provided),
                own as Context.Context<never>,
              )
            const store = factory.storeFingerprintOf(declarations.store)
            // A plugin's layer is checked where it is written (`defineServerPlugin`); here it
            // is any layer, given all it may use. What it still misses fails its load. Built as
            // `Layer.buildWithScope` does, its failure told before its own scope closes.
            const provides = yield* (
              Layer.buildWithMemoMap(
                layer,
                tellingFailures(memoMap, failed),
                scope,
              ) as unknown as Effect.Effect<Context.Context<never>, unknown>
            ).pipe(Effect.provide(env))
            if (side.rpcs === undefined) {
              return { provides, rpc: null, store, imported } satisfies Built
            }
            const endpoint = yield* (
              RpcServer.toHttpEffectWebsocket(side.rpcs) as unknown as Effect.Effect<
                RpcEndpoint,
                never,
                Scope.Scope
              >
            ).pipe(Effect.provide(Context.merge(provides, serialization)), Scope.provide(scope))
            const rpc: RpcEndpoint = endpoint.pipe(Effect.annotateLogs(PLUGIN_LOG_KEY, id))
            return { provides, rpc, store, imported } satisfies Built
          })

        /** Starts the server side of `plugin` in `scope`, as the app starts: imported, then built. */
        const start = (
          plugin: PluginIdentity,
          scope: Scope.Scope,
          memoMap: Layer.MemoMap,
          failed: (cause: Cause.Cause<unknown>) => void,
        ) =>
          Effect.gen(function* () {
            const entry = plugin.entries.server
            // A plugin without a server side runs no code here: it is loaded as it is, once what
            // its project fixes of it is judged.
            if (entry === undefined) {
              yield* factory.declareWithoutServer(plugin, scope)
              return {
                provides: Context.empty(),
                rpc: null,
                store: null,
                imported: null,
              } satisfies Built
            }
            return yield* build(plugin, yield* importOf(plugin, entry), scope, memoMap, failed)
          })

        /** The table of memoized layers the app starts its plugins with. */
        const appMemoMap = Effect.withFiber((fiber) =>
          Effect.succeed(Layer.CurrentMemoMap.forkOrCreate(fiber.context)),
        )

        /**
         * Runs `body` for `plugin` in a scope of its own, closed when it fails, both within
         * `LOAD_TIMEOUT`: in a fiber of its own, awaited no longer, so that what never ends is
         * left behind rather than waited for. Gives what runs, or why it does not.
         */
        const attempt = (
          plugin: PluginIdentity,
          body: (
            scope: Scope.Scope,
            failed: (cause: Cause.Cause<unknown>) => void,
          ) => Effect.Effect<Built, unknown>,
        ) =>
          Effect.gen(function* () {
            const scope = yield* Scope.fork(layerScope)
            // Its outcome, known before the fiber ends when it is a failure whose close hangs; and
            // how its layer failed, known before that layer's own close, which may hang too.
            const outcome: {
              started?: Exit.Exit<Built, unknown>
              failing?: Cause.Cause<unknown>
            } = {}
            const trying = yield* Effect.forkDetach(
              Effect.gen(function* () {
                const started = yield* Effect.exit(
                  body(scope, (cause) => {
                    // The first is where it broke; the layers around it fail with it.
                    outcome.failing ??= cause
                  }),
                )
                outcome.started = started
                if (Exit.isFailure(started)) yield* Scope.close(scope, Exit.void)
              }),
            )
            const ended = yield* Fiber.await(trying).pipe(
              Effect.timeoutOption(LOAD_TIMEOUT),
              Effect.onInterrupt(() => Effect.sync(() => trying.interruptUnsafe())),
            )
            const { started, failing } = outcome
            if (Option.isNone(ended)) {
              // Asked, never awaited: a layer may hold out, a finalizer may hang. What is added to
              // a closed scope later is released at once.
              trying.interruptUnsafe()
              if (started === undefined) yield* Effect.forkDetach(Scope.close(scope, Exit.void))
            }
            if (started === undefined && failing !== undefined) {
              yield* Effect.logWarning(
                "A plugin could not be loaded, and what it held did not close in time",
                loggedOf(failing),
              )
              return { _tag: "Failed", cause: failing } as const
            }
            if (started === undefined) {
              yield* Effect.logWarning("A plugin did not finish loading in time")
              return { _tag: "TimedOut" } as const
            }
            if (Exit.isSuccess(started)) {
              const ended = yield* Deferred.make<void>()
              const value = started.value
              const rpc =
                value.rpc === null
                  ? null
                  : value.rpc.pipe(
                      // Unloaded, its sockets are cut: the page reconnects to what follows.
                      Effect.raceFirst(
                        Effect.as(Deferred.await(ended), HttpServerResponse.empty()),
                      ),
                    )
              return { _tag: "Loaded", loaded: { ...value, rpc, scope, ended } } as const
            }
            // The cause quotes what the plugin threw.
            yield* Effect.logWarning("A plugin could not be loaded", loggedOf(started.cause))
            return { _tag: "Failed", cause: started.cause } as const
          }).pipe(Effect.annotateLogs(PLUGIN_LOG_KEY, plugin.manifest.id))

        /** Keeps what came of loading `plugin`: it runs, or why it does not. */
        const settle = (
          plugin: PluginIdentity,
          outcome: Effect.Success<ReturnType<typeof attempt>>,
        ) => {
          const { id } = plugin.manifest
          switch (outcome._tag) {
            case "Loaded":
              loaded.set(id, outcome.loaded)
              failures.delete(id)
              return
            case "Failed":
              failures.set(id, messageOf(outcome.cause))
              return
            case "TimedOut":
              failures.set(
                id,
                PluginsMessages.text("loadTimedOut", { ms: Duration.toMillis(LOAD_TIMEOUT) }),
              )
          }
        }

        const { order, refused } = loadOrder(
          new Map([...found].map(([id, { manifest }]) => [id, manifest])),
        )
        for (const [id, reason] of refused) failures.set(id, reason)
        /**
         * Loads `id` with `body`, unless it is off, or one it needs is off or does not run: what
         * came of it is kept, whichever.
         */
        const loadOne = (
          id: string,
          body: (plugin: PluginIdentity) => ReturnType<typeof attempt>,
        ) =>
          Effect.gen(function* () {
            const plugin = found.get(id)
            blocked.delete(id)
            if (plugin === undefined || off.has(id)) return
            const needs = plugin.manifest.dependencies ?? []
            const without = needs.find(isOff)
            if (without !== undefined) {
              const name = found.get(without)?.manifest.name ?? without
              blocked.set(id, PluginsMessages.text("needsOff", { needs: name }))
              return
            }
            // A plugin whose dependency just failed cannot run either.
            const missing = needs.find((needed) => !loaded.has(needed))
            if (missing !== undefined) {
              failures.set(id, PluginsMessages.text("needsFailed", { needs: missing }))
              return
            }
            settle(plugin, yield* body(plugin))
          })

        for (const id of order) {
          yield* loadOne(id, (plugin) =>
            Effect.flatMap(appMemoMap, (memoMap) =>
              attempt(plugin, (scope, failed) => start(plugin, scope, memoMap, failed)),
            ),
          )
        }
        yield* publish

        /**
         * What of `cause` a swap tells: one line, the plugin's folder left out of it, scrubbed of
         * the vault's secrets, `ERROR_LIMIT` characters at most.
         */
        const errorOf = (plugin: PluginIdentity, cause: Cause.Cause<unknown> | null) =>
          Effect.gen(function* () {
            const error = cause === null ? null : Cause.squash(cause)
            const line =
              error === null
                ? `It did not load within ${Duration.toMillis(LOAD_TIMEOUT)} ms.`
                : Schema.is(Refused)(error)
                  ? isLiteral(error.message)
                    ? error.message.literal
                    : error.message.key
                  : errorLineOf(error, plugin.directory)
            const short = (line.split("\n")[0] ?? "").split(`${plugin.directory}${sep}`).join("")
            const scrubbed = yield* redactor.scrub(short)
            return scrubbed.length > ERROR_LIMIT
              ? `${scrubbed.slice(0, ERROR_LIMIT - 1)}…`
              : scrubbed
          })

        /** Closes what `old` held, within `LOAD_TIMEOUT`: past it, left to end on its own. */
        const unload = (id: string, old: Loaded) =>
          Effect.gen(function* () {
            loaded.delete(id)
            yield* Deferred.succeed(old.ended, undefined)
            const closing = yield* Effect.forkDetach(Scope.close(old.scope, Exit.void))
            const closed = yield* Fiber.await(closing).pipe(Effect.timeoutOption(LOAD_TIMEOUT))
            if (Option.isNone(closed)) {
              yield* Effect.logWarning("A plugin's previous version did not close in time")
            }
          })

        /** The next generation of `id`: a number never used twice, failed renewals counted. */
        const renew = (id: string, directory: string) =>
          Effect.gen(function* () {
            if (loader.renew === null) return running.get(id) ?? 0
            yield* loader.renew(directory)
            const next = (renewed.get(id) ?? 0) + 1
            renewed.set(id, next)
            return next
          })

        /** The files of `files` and `more`, each once, in the order they came. */
        const mergedFiles = (files: ReadonlyArray<string>, more: ReadonlyArray<string>) =>
          [...files, ...more].filter((file, i, all) => all.indexOf(file) === i)

        /**
         * Swaps `id` for its sources as they are, with the files of a swap of it held before;
         * one swap at a time. Something of it runs: the swap is held, and a fiber makes it once
         * nothing of it runs.
         */
        const swapOne = (id: string, asked: ReadonlyArray<string>, by: SwapAsker) =>
          Effect.gen(function* () {
            const startedAt = yield* Clock.currentTimeMillis
            const plugin = found.get(id)
            const files = mergedFiles(held.get(id) ?? [], asked)
            const base = {
              plugin: id,
              by,
              startedAt,
              ms: null,
              files,
              error: null,
              busy: [],
              storeChanged: false,
              generation: running.get(id) ?? 0,
              dependents: [],
            } satisfies Omit<Swap, "outcome" | "reason">
            // A loader that cannot renew, a plugin without a server side to swap: a restart.
            if (
              plugin === undefined ||
              !reloadableOf(plugin) ||
              plugin.entries.server === undefined
            ) {
              return { ...base, outcome: "restart", reason: "notRenewable" } satisfies Swap
            }
            // What depends on it, or uses it, captured what it gives: a restart reloads them all.
            const dependents = [...loaded.keys()].filter((other) => {
              const manifest = found.get(other)?.manifest
              return (
                other !== id &&
                ((manifest?.dependencies ?? []).includes(id) || (manifest?.uses ?? []).includes(id))
              )
            })
            if (dependents.length > 0) {
              return {
                ...base,
                outcome: "restart",
                reason: "dependents",
                dependents,
              } satisfies Swap
            }
            const entry = plugin.entries.server
            const old = loaded.get(id)
            const ms = Effect.map(Clock.currentTimeMillis, (now) => now - startedAt)
            if (old === undefined) {
              // It had failed: loaded as when the app starts, its sources as they are now.
              held.delete(id)
              const generation = yield* renew(id, plugin.directory)
              const memoMap = yield* Layer.makeMemoMap
              const outcome = yield* attempt(plugin, (scope, failed) =>
                start(plugin, scope, memoMap, failed),
              )
              settle(plugin, outcome)
              if (outcome._tag === "Loaded") {
                running.set(id, generation)
                return {
                  ...base,
                  outcome: "reloaded",
                  reason: null,
                  ms: yield* ms,
                  generation,
                } satisfies Swap
              }
              return {
                ...base,
                outcome: "failed",
                reason: null,
                ms: yield* ms,
                error: yield* errorOf(plugin, outcome._tag === "Failed" ? outcome.cause : null),
              } satisfies Swap
            }
            const closed = yield* gate.close(id)
            if (closed._tag === "Busy") {
              // An old body on a closed scope has no defined behaviour: the swap waits for it.
              held.set(id, files)
              if (!waiting.has(id)) {
                waiting.add(id)
                yield* Effect.forkIn(madeOnceFree(id), layerScope)
              }
              return { ...base, outcome: "held", reason: null, busy: closed.busy } satisfies Swap
            }
            held.delete(id)
            return yield* Effect.gen(function* () {
              // Imported first: a module that does not import leaves the previous version whole.
              const generation = yield* renew(id, plugin.directory)
              const imported = yield* importOf(plugin, entry).pipe(
                Effect.timeoutOption(LOAD_TIMEOUT),
                Effect.exit,
              )
              if (Exit.isFailure(imported) || Option.isNone(imported.value)) {
                const cause = Exit.isFailure(imported) ? imported.cause : null
                if (cause !== null) {
                  yield* Effect.logWarning("A plugin's change did not load", loggedOf(cause))
                }
                return {
                  ...base,
                  outcome: "kept",
                  reason: null,
                  ms: yield* ms,
                  error: yield* errorOf(plugin, cause),
                } satisfies Swap
              }
              const next = imported.value.value
              yield* unload(id, old)
              // Built on a table of its own: nothing of the previous version is reused.
              const memoMap = yield* Layer.makeMemoMap
              const outcome = yield* attempt(plugin, (scope, failed) =>
                build(plugin, next, scope, memoMap, failed),
              )
              if (outcome._tag === "Loaded") {
                settle(plugin, outcome)
                running.set(id, generation)
                return {
                  ...base,
                  outcome: "reloaded",
                  reason: null,
                  ms: yield* ms,
                  storeChanged: outcome.loaded.store !== old.store,
                  generation,
                } satisfies Swap
              }
              const error = yield* errorOf(plugin, outcome._tag === "Failed" ? outcome.cause : null)
              // The last version that worked: its module is still in memory, built again in a
              // scope of its own, its files opened again with its own specs.
              const back =
                old.imported === null
                  ? null
                  : yield* attempt(plugin, (scope, failed) =>
                      Effect.flatMap(Layer.makeMemoMap, (memoMap) =>
                        build(plugin, old.imported as Imported, scope, memoMap, failed),
                      ),
                    )
              if (back?._tag === "Loaded") {
                settle(plugin, back)
                return {
                  ...base,
                  outcome: "kept",
                  reason: null,
                  ms: yield* ms,
                  error,
                  // Its new declaration was put in place, and emptied the rows if it differed.
                  storeChanged: factory.storeFingerprintOf(next.declarations.store) !== old.store,
                } satisfies Swap
              }
              settle(plugin, outcome)
              running.delete(id)
              return {
                ...base,
                outcome: "failed",
                reason: null,
                ms: yield* ms,
                error,
                generation: 0,
              } satisfies Swap
            }).pipe(Effect.ensuring(gate.reopen(id)))
          }).pipe(
            Effect.tap((swap) =>
              Effect.gen(function* () {
                const shown = reloadOf(swap)
                if (shown !== null) lastReload.set(id, shown)
                yield* publish
                yield* Effect.logInfo("A plugin was swapped").pipe(
                  Effect.annotateLogs({ outcome: swap.outcome, reason: swap.reason ?? "" }),
                )
              }),
            ),
            Effect.annotateLogs(PLUGIN_LOG_KEY, id),
          )

        /** `effect`, the RPCs of the plugins `ids` waiting for its end (`rpcOf`). */
        const whileSwapping = <A, E>(ids: ReadonlyArray<string>, effect: Effect.Effect<A, E>) =>
          Effect.acquireUseRelease(
            SubscriptionRef.update(swapping, (now) => new Set([...now, ...ids])),
            () => effect,
            () =>
              SubscriptionRef.update(
                swapping,
                (now) => new Set([...now].filter((id) => !ids.includes(id))),
              ),
          )

        /** Swaps each of `asked` in load order, each once, its files together: one batch at a time. */
        const swapAll = (
          asked: ReadonlyArray<{ readonly id: string; readonly files: ReadonlyArray<string> }>,
          by: SwapAsker,
        ) =>
          swapLock.withPermits(1)(
            Effect.suspend(() =>
              Effect.forEach(
                [...order, ...asked.map(({ id }) => id).filter((id) => !order.includes(id))]
                  .filter((id, i, all) => all.indexOf(id) === i)
                  // Off, nothing of it runs: its files are read as they are once it is on.
                  .filter((id) => !isOff(id))
                  // A held swap another batch made meanwhile is not made twice.
                  .filter((id) => by !== "held" || held.has(id))
                  .flatMap((id) => {
                    const files = asked
                      .filter((one) => one.id === id)
                      .flatMap((one) => one.files)
                      .filter((file, i, all) => all.indexOf(file) === i)
                    return asked.some((one) => one.id === id) ? [{ id, files }] : []
                  }),
                ({ id, files }) =>
                  whileSwapping([id], swapOne(id, files, by)).pipe(
                    Effect.tap((swap) => PubSub.publish(swapped, swap)),
                  ),
              ),
            ),
          )

        /**
         * Makes the held swap of `id` once nothing of it runs, again while something came in
         * first; ends once no swap of it is held (made, or made by a later batch).
         */
        const madeOnceFree = (id: string): Effect.Effect<void> =>
          Effect.gen(function* () {
            while (held.has(id)) {
              yield* gate.busy(id).pipe(
                Stream.filter((busy) => busy.length === 0),
                Stream.runHead,
              )
              if (!held.has(id)) return
              yield* swapAll([{ id, files: [] }], "held")
            }
          }).pipe(
            Effect.ensuring(Effect.sync(() => waiting.delete(id))),
            Effect.annotateLogs(PLUGIN_LOG_KEY, id),
          )

        const refusal = (message: Text) => new Refused({ message })

        /** `id` and every plugin that needs or uses it, through others too, in load order. */
        const withDependents = (id: string): ReadonlyArray<string> => {
          const reached = new Set([id])
          // In load order, what a plugin needs or uses comes before it: one pass reaches them all.
          for (const other of order) {
            const { dependencies = [], uses = [] } = found.get(other)?.manifest ?? {}
            if ([...dependencies, ...uses].some((one) => reached.has(one))) reached.add(other)
          }
          return order.filter((one) => reached.has(one))
        }

        /** Loads `id` again, once unloaded (`old`, what ran of it, if it did), on what runs now. */
        const loadAgain = (id: string, old: Loaded | undefined) =>
          loadOne(id, (plugin) =>
            Effect.gen(function* () {
              const memoMap = yield* Layer.makeMemoMap
              const imported = old?.imported ?? null
              // The version that ran, which a save that does not load may have kept.
              if (imported !== null) {
                return yield* attempt(plugin, (scope, failed) =>
                  build(plugin, imported, scope, memoMap, failed),
                )
              }
              // Its files may have changed while it did not run.
              const generation = reloadableOf(plugin) ? yield* renew(id, plugin.directory) : null
              const outcome = yield* attempt(plugin, (scope, failed) =>
                start(plugin, scope, memoMap, failed),
              )
              if (generation !== null && outcome._tag === "Loaded") running.set(id, generation)
              return outcome
            }),
          )

        /** Turns `id` on or off (`setEnabled`), one at a time with the swaps. */
        const toggle = (id: string, enabled: boolean) =>
          Effect.gen(function* () {
            if (enabled === !off.has(id)) return
            const affected = withDependents(id)
            const closed: Array<string> = []
            yield* Effect.gen(function* () {
              for (const one of affected) {
                const closing = yield* gate.close(one)
                if (closing._tag === "Busy") {
                  return yield* refusal(
                    PluginsMessages.text("toggleBusy", {
                      first: closing.busy[0]?.label ?? one,
                      more: closing.busy.length - 1,
                    }),
                  )
                }
                closed.push(one)
              }
              if (enabled) off.delete(id)
              else off.add(id)
              yield* file.write({ version: 1, off: [...off] })
              const before = new Map(loaded)
              // What depends on a plugin goes before it, and comes back after it.
              for (const one of affected.toReversed()) {
                const old = loaded.get(one)
                if (old !== undefined) yield* unload(one, old)
              }
              for (const one of affected) {
                yield* loadAgain(one, before.get(one))
                // Off, it has no swap to wait for: its files are read once it is on.
                if (isOff(one)) held.delete(one)
              }
              yield* publish
              yield* Effect.logInfo(enabled ? "A plugin was turned on" : "A plugin was turned off")
            }).pipe(Effect.ensuring(Effect.forEach(closed, gate.reopen, { discard: true })))
          }).pipe(Effect.annotateLogs(PLUGIN_LOG_KEY, id))

        return Plugins.of({
          list: SubscriptionRef.get(plugins),
          changes: SubscriptionRef.changes(plugins),
          rpcOf: Effect.fn("plugins.Plugins.rpcOf")(function* (id: string) {
            // A swap under way ends first: the page reaches the version that follows.
            yield* SubscriptionRef.changes(swapping).pipe(
              Stream.filter((ids) => !ids.has(id)),
              Stream.runHead,
            )
            return yield* Effect.sync(() => loaded.get(id)?.rpc ?? null)
          }),
          reload: Effect.fn("plugins.Plugins.reload")(function* (
            asked: ReadonlyArray<{ readonly id: string; readonly files: ReadonlyArray<string> }>,
            by: SwapAsker = "change",
          ) {
            return yield* swapAll(asked, by)
          }),
          reloadOne: Effect.fn("plugins.Plugins.reloadOne")(function* (id: string) {
            const plugin = found.get(id)
            if (plugin === undefined) {
              return yield* refusal(PluginsMessages.text("unknownPlugin", { id }))
            }
            if (loader.renew === null) return yield* refusal(PluginsMessages.text("notWatched"))
            if (!reloadableOf(plugin)) return yield* refusal(PluginsMessages.text("notReloadable"))
            if (isOff(id)) return yield* refusal(PluginsMessages.text("reloadOff"))
            const [swap] = yield* swapAll([{ id, files: [] }], "person")
            if (swap?.outcome === "restart" && swap.reason === "dependents") {
              return yield* refusal(
                PluginsMessages.text("needsRestart", { others: swap.dependents.join(", ") }),
              )
            }
            const shown = swap === undefined ? null : reloadOf(swap)
            if (shown === null) return yield* refusal(PluginsMessages.text("notReloadable"))
            return shown
          }),
          setEnabled: Effect.fn("plugins.Plugins.setEnabled")(function* (
            id: string,
            enabled: boolean,
          ) {
            if (!found.has(id)) {
              return yield* refusal(PluginsMessages.text("unknownPlugin", { id }))
            }
            // Of the host, not of the page that asks: a page closed meanwhile cuts nothing half way.
            const turning = yield* Effect.forkIn(
              swapLock.withPermits(1)(whileSwapping(withDependents(id), toggle(id, enabled))),
              layerScope,
            )
            yield* Fiber.join(turning)
          }),
          swaps: Stream.fromPubSub(swapped),
          swapping: SubscriptionRef.changes(swapping),
        })
      }),
    )
}
