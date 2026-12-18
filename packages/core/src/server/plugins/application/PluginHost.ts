import { relative } from "node:path"
import {
  EventDeclaration,
  FALLBACK_CATEGORY,
  literal,
  NoticeKind,
  Plugin,
  PluginsMessages,
  Refused,
  SettingsField,
  type Text,
} from "@daive/sdk/contracts"
import { Plugins as PluginsFacet, type ServerPlugin, StoreSpec } from "@daive/sdk/server"
import {
  Cause,
  Context,
  Duration,
  Effect,
  Exit,
  Fiber,
  Layer,
  Option,
  Predicate,
  Schema,
  Scope,
  type Stream,
  SubscriptionRef,
} from "effect"
import type { HttpServerRequest, HttpServerResponse } from "effect/http"
import { RpcSerialization, RpcServer } from "effect/rpc"
import { distinctSources, type PluginSource } from "../../../project/index.ts"
import { loadOrder } from "../domain/loadOrder.ts"
import {
  type PluginDeclarations,
  PluginEnvFactory,
  type PluginIdentity,
} from "../ports/PluginEnvFactory.ts"
import { PluginLoader } from "../ports/PluginLoader.ts"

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

/** A plugin whose server side runs. */
interface Loaded {
  /** What its layer gives, which the plugins that depend on it, or use it, find in theirs. */
  readonly provides: Context.Context<never>
  readonly rpc: RpcEndpoint | null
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
})

/** The keys of `Declarations`: what a server side declares as data. */
const DECLARED = ["settings", "notices", "events", "store"] as const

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
      ({ settings = [], notices = [], events = [], store }): PluginDeclarations => ({
        settings,
        notices,
        events,
        store: store ?? null,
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
 * it.
 */
export class Plugins extends Context.Service<
  Plugins,
  {
    /** Every plugin, by name, now. */
    readonly list: Effect.Effect<ReadonlyArray<Plugin>>
    /** Every plugin, by name, at once and then on every change. */
    readonly changes: Stream.Stream<ReadonlyArray<Plugin>>
    /** What answers the RPCs of the plugin `id`, if it is loaded and has some. */
    readonly rpcOf: (id: string) => Effect.Effect<RpcEndpoint | null>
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
        const plugins = yield* SubscriptionRef.make<ReadonlyArray<Plugin>>([])

        const publish = Effect.suspend(() =>
          SubscriptionRef.set(
            plugins,
            [...found.values()]
              .toSorted((a, b) => a.manifest.name.localeCompare(b.manifest.name))
              .map(
                ({ manifest, entries }) =>
                  new Plugin({
                    manifest,
                    state: loaded.has(manifest.id) ? "active" : "failed",
                    error: failures.get(manifest.id) ?? null,
                    // The sides its source has a file for: nothing is looked for in its folder.
                    server: entries.server !== undefined,
                    web: entries.web !== undefined,
                  }),
              ),
          ),
        )

        /** Starts the server side of `plugin` in `scope`, telling `failed` how its layer fails. */
        const start = (
          plugin: PluginIdentity,
          scope: Scope.Scope,
          failed: (cause: Cause.Cause<unknown>) => void,
        ) =>
          Effect.gen(function* () {
            const { id } = plugin.manifest
            const entry = plugin.entries.server
            // A plugin without a server side runs no code here: it is loaded as it is, once what
            // its project fixes of it is judged.
            if (entry === undefined) {
              yield* factory.declareWithoutServer(plugin, scope)
              return { provides: Context.empty(), rpc: null } satisfies Loaded
            }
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
            if (side.id !== id) {
              return yield* new Refused({
                message: PluginsMessages.text("sideDeclaredFor", {
                  side: "server",
                  declared: String(side.id),
                  manifest: id,
                }),
              })
            }
            const declarations = yield* declarationsOf(relative(plugin.directory, entry), side)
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
            // A plugin's layer is checked where it is written (`defineServerPlugin`); here it
            // is any layer, given all it may use. What it still misses fails its load. Built as
            // `Layer.buildWithScope` does, its failure told before its own scope closes.
            const layer = side.layer
            const provides = yield* (
              Effect.withFiber((fiber) =>
                Layer.buildWithMemoMap(
                  layer,
                  tellingFailures(Layer.CurrentMemoMap.forkOrCreate(fiber.context), failed),
                  scope,
                ),
              ) as unknown as Effect.Effect<Context.Context<never>, unknown>
            ).pipe(Effect.provide(env))
            if (side.rpcs === undefined) return { provides, rpc: null } satisfies Loaded
            const endpoint = yield* (
              RpcServer.toHttpEffectWebsocket(side.rpcs) as unknown as Effect.Effect<
                RpcEndpoint,
                never,
                Scope.Scope
              >
            ).pipe(Effect.provide(Context.merge(provides, serialization)), Scope.provide(scope))
            const rpc: RpcEndpoint = endpoint.pipe(Effect.annotateLogs(PLUGIN_LOG_KEY, id))
            return { provides, rpc } satisfies Loaded
          })

        /**
         * Runs the server side of `plugin`, in a scope of its own closed when it fails, both within
         * `LOAD_TIMEOUT`: in a fiber of its own, awaited no longer, so that what never ends is
         * left behind rather than waited for.
         */
        const load = (plugin: PluginIdentity) =>
          Effect.gen(function* () {
            const { id } = plugin.manifest
            const scope = yield* Scope.fork(layerScope)
            // Its outcome, known before the fiber ends when it is a failure whose close hangs; and
            // how its layer failed, known before that layer's own close, which may hang too.
            const outcome: {
              started?: Exit.Exit<Loaded, unknown>
              failing?: Cause.Cause<unknown>
            } = {}
            const attempt = yield* Effect.forkDetach(
              Effect.gen(function* () {
                const started = yield* Effect.exit(
                  start(plugin, scope, (cause) => {
                    // The first is where it broke; the layers around it fail with it.
                    outcome.failing ??= cause
                  }),
                )
                outcome.started = started
                if (Exit.isFailure(started)) yield* Scope.close(scope, Exit.void)
              }),
            )
            const ended = yield* Fiber.await(attempt).pipe(
              Effect.timeoutOption(LOAD_TIMEOUT),
              Effect.onInterrupt(() => Effect.sync(() => attempt.interruptUnsafe())),
            )
            const { started, failing } = outcome
            if (Option.isNone(ended)) {
              // Asked, never awaited: a layer may hold out, a finalizer may hang. What is added to
              // a closed scope later is released at once.
              attempt.interruptUnsafe()
              if (started === undefined) yield* Effect.forkDetach(Scope.close(scope, Exit.void))
            }
            if (started === undefined && failing !== undefined) {
              failures.set(id, messageOf(failing))
              yield* Effect.logWarning(
                "A plugin could not be loaded, and what it held did not close in time",
                loggedOf(failing),
              )
              return
            }
            if (started === undefined) {
              const ms = Duration.toMillis(LOAD_TIMEOUT)
              failures.set(id, PluginsMessages.text("loadTimedOut", { ms }))
              yield* Effect.logWarning("A plugin did not finish loading in time")
              return
            }
            if (Exit.isSuccess(started)) {
              loaded.set(id, started.value)
              return
            }
            failures.set(id, messageOf(started.cause))
            // The cause quotes what the plugin threw.
            yield* Effect.logWarning("A plugin could not be loaded", loggedOf(started.cause))
          }).pipe(Effect.annotateLogs(PLUGIN_LOG_KEY, plugin.manifest.id))

        const { order, refused } = loadOrder(
          new Map([...found].map(([id, { manifest }]) => [id, manifest])),
        )
        for (const [id, reason] of refused) failures.set(id, reason)
        for (const id of order) {
          const plugin = found.get(id)
          if (plugin === undefined) continue
          // A plugin whose dependency just failed cannot run either.
          const missing = (plugin.manifest.dependencies ?? []).find((needed) => !loaded.has(needed))
          if (missing !== undefined) {
            failures.set(id, PluginsMessages.text("needsFailed", { needs: missing }))
            continue
          }
          yield* load(plugin)
        }
        yield* publish

        return Plugins.of({
          list: SubscriptionRef.get(plugins),
          changes: SubscriptionRef.changes(plugins),
          rpcOf: Effect.fn("plugins.Plugins.rpcOf")(function* (id: string) {
            return yield* Effect.sync(() => loaded.get(id)?.rpc ?? null)
          }),
        })
      }),
    )
}
