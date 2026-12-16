/**
 * The harness of the core: the real app, wired by `makeApp` (`isolatedApp`), in this process, on
 * an ephemeral port, with a temporary home and an isolated child environment. The core's tests and
 * the plugins' tests use it; it never touches the person's Daive or the network.
 */
import { resolve } from "node:path"
import { CORE_RPC_PATH, CoreRpcs, pluginRpcPath } from "@daive/sdk/contracts"
import { NodeHttpServer, NodeServices, NodeSocket } from "@effect/platform-node"
import { Effect, FileSystem, Layer, type Scope } from "effect"
import { HttpRouter, HttpServer } from "effect/http"
import {
  type Rpc,
  RpcClient,
  type RpcClientError,
  type RpcGroup,
  RpcSerialization,
} from "effect/rpc"
import {
  loadProject,
  type PluginSource,
  type ProjectDescriptor,
  sourceAt,
} from "../project/index.ts"
import { type CoreServices, isolatedApp } from "../server/app/index.ts"

export interface TestAppOptions {
  /** The folder of a project (its `daive.config.ts`), whose plugins the app runs. */
  readonly project?: string
  /**
   * The plugins the app runs instead of a project's: each a plugin's folder (read as `loadProject`
   * reads a folder it lists) or a source read already. None when neither is given.
   */
  readonly plugins?: ReadonlyArray<string | PluginSource>
  /** A home to reuse (restart tests); a temporary one, gone with the test, otherwise. */
  readonly home?: string
  /** The port of an interface served apart from the app, whose pages may call it (`WebPort`). */
  readonly webPort?: number
}

/** Dies with `message` and the reason: whoever wrote the test gave something that is not there. */
const refusedWith =
  (message: string) =>
  (refused: { readonly message: string }): Error =>
    new Error(`${message} ${refused.message}`)

/** The project a test's app runs, as `TestAppOptions` says, its home given as its folder. */
const projectOf = (options: TestAppOptions, home: string) =>
  Effect.gen(function* () {
    if (options.project !== undefined) {
      return yield* loadProject(options.project).pipe(
        Effect.mapError(
          refusedWith(
            'TestApp has no project to run. Give TestApp the folder of a project ("project") or the folders of its plugins ("plugins").',
          ),
        ),
      )
    }
    const plugins: Array<PluginSource> = []
    for (const plugin of options.plugins ?? []) {
      plugins.push(
        typeof plugin === "string"
          ? yield* sourceAt(resolve(plugin), "local").pipe(
              Effect.mapError(refusedWith(`TestApp cannot read the plugin in ${plugin}.`)),
            )
          : plugin,
      )
    }
    const project: ProjectDescriptor = { root: home, name: "test", plugins }
    return project
  }).pipe(Effect.orDie)

/** The home of a test: `directory`, or a temporary folder removed when the app stops. */
const homeOf = (directory: string | undefined) =>
  directory === undefined
    ? Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        return yield* fs.makeTempDirectoryScoped({ prefix: "daive-test-" })
      }).pipe(Effect.orDie)
    : Effect.succeed(directory)

/**
 * The real app in this process, on an ephemeral port (`NodeHttpServer.layerTest`), in mode `test`,
 * as `TestAppOptions` says. Reach it with `coreClient` and `pluginClient`.
 */
export const TestApp = (
  options: TestAppOptions = {},
): Layer.Layer<CoreServices | HttpServer.HttpServer> => {
  const app = Layer.unwrap(
    Effect.gen(function* () {
      const home = yield* homeOf(options.home)
      const project = yield* projectOf(options, home)
      return isolatedApp({ home, mode: "test", project, webPort: options.webPort ?? null })
    }),
  )
  return HttpRouter.serve(app, { disableLogger: true, disableListenLog: true }).pipe(
    Layer.provideMerge(Layer.mergeAll(NodeHttpServer.layerTest, NodeServices.layer)),
    Layer.orDie,
  )
}

/**
 * The client transport of the web interface: WebSocket + JSON at `path` of the test server, from
 * the app's own `Origin` as the browser sends it (`LocalOnly` refuses a WebSocket without one, or
 * from another port).
 */
const protocolAt = (path: string) =>
  Layer.unwrap(
    HttpServer.addressFormattedWith((address) =>
      Effect.succeed(
        RpcClient.layerProtocolSocket().pipe(
          Layer.provide(
            NodeSocket.layerWebSocket(`${address.replace(/^http/, "ws")}${path}`, {
              headers: { origin: address },
            }),
          ),
          Layer.provide(RpcSerialization.layerJson),
        ),
      ),
    ),
  )

/** A client of `group` at `path`, open until the scope closes. */
const clientAt = <R extends Rpc.Any>(path: string, group: RpcGroup.RpcGroup<R>) =>
  Effect.gen(function* () {
    const protocol = yield* Layer.build(protocolAt(path))
    return yield* RpcClient.make(group).pipe(Effect.provide(protocol))
  })

/** A client of every core RPC, as the web interface holds it. */
export const coreClient: Effect.Effect<
  RpcClient.FromGroup<typeof CoreRpcs, RpcClientError.RpcClientError>,
  never,
  Scope.Scope | HttpServer.HttpServer
> = clientAt(CORE_RPC_PATH, CoreRpcs)

/** A client of the RPCs of the plugin `id`, on its own WebSocket. */
export const pluginClient = <R extends Rpc.Any>(
  id: string,
  group: RpcGroup.RpcGroup<R>,
): Effect.Effect<
  RpcClient.RpcClient<R, RpcClientError.RpcClientError>,
  never,
  Scope.Scope | HttpServer.HttpServer
> => clientAt(pluginRpcPath(id), group)
