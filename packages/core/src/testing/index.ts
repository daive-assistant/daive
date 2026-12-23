/**
 * The harness of the core: the real app, wired by `makeApp` (`isolatedApp`), in this process, on
 * an ephemeral port, with a temporary home, a scripted Claude Code, a vault in memory and an
 * isolated child environment. The core's tests and the plugins' tests use it; it never touches the
 * person's Daive, their Claude Code or the network.
 */
import { resolve } from "node:path"
import { CORE_RPC_PATH, CoreRpcs, pluginRpcPath, type SecretUse } from "@daive/sdk/contracts"
import type { SandboxCli, ScriptedConversation } from "@daive/sdk/sandbox"
import { NodeHttpServer, NodeServices, NodeSocket } from "@effect/platform-node"
import { Context, Effect, FileSystem, Layer, Redacted, type Scope } from "effect"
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
import { AccessToken, DevChannel } from "../server/platform/index.ts"
import { DynamicImportLoader, type PluginLoader } from "../server/plugins/index.ts"
import { Keeper } from "../server/secrets/index.ts"
import { type ConversationRequest, ScriptedHub } from "../server/sessions/index.ts"

export { AccessToken, DevChannel } from "../server/platform/index.ts"
export { MemoryPluginLoader, Plugins } from "../server/plugins/index.ts"
export { HANG_CUE, HeldSessions, SCRIPTED_MODEL, ScriptedHub } from "../server/sessions/index.ts"

/** What the scripted Claude Code of a test was asked: each conversation it opened, the latest last. */
export class ClaudeCodeCalls extends Context.Service<
  ClaudeCodeCalls,
  { readonly opened: ReadonlyArray<ConversationRequest> }
>()("@daive/core/testing/ClaudeCodeCalls") {}

/**
 * The scripted Claude Code of a test: the cues its sessions wait for (`step.waitCue`, `hang`),
 * released with `happen`, and what the next session plays.
 */
export class Scripted extends Context.Service<Scripted, ScriptedHub>()(
  "@daive/core/testing/Scripted",
) {}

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
  /** Scripted Claude Code conversations beside the core's (`/conversation <id>` picks one). */
  readonly conversations?: ReadonlyArray<ScriptedConversation>
  /**
   * The hub of its scripted Claude Code, to share one across the apps of a test (a restart); a
   * hub of its own otherwise.
   */
  readonly hub?: ScriptedHub
  /**
   * How its plugins are imported: `MemoryPluginLoader` lets a test change a plugin's code; each
   * file imported once, as Node keeps it, otherwise.
   */
  readonly loader?: Layer.Layer<PluginLoader>
  /**
   * The channel of a `daive` command that watches it (`DevChannel.layerTest`): what the test
   * asks is reloaded, and answered there. Nobody watches it otherwise.
   */
  readonly dev?: Layer.Layer<DevChannel>
  /**
   * Fake programs, as a plugin's sandbox entry declares them (`SandboxPlugin.clis`): each put in
   * the home's `bin` under its `name`, run by the running node, so that a child a plugin starts
   * through `ChildEnv` finds it by name. None without.
   */
  readonly clis?: ReadonlyArray<SandboxCli>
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
 * as `TestAppOptions` says: Claude Code scripted at pace 0, secrets in memory. Reach it with
 * `coreClient` and `pluginClient`; `Scripted` and `ClaudeCodeCalls` drive and read its Claude Code.
 */
export const TestApp = (
  options: TestAppOptions = {},
): Layer.Layer<CoreServices | ClaudeCodeCalls | Scripted | HttpServer.HttpServer> => {
  const hub = options.hub ?? new ScriptedHub()
  const app = Layer.unwrap(
    Effect.gen(function* () {
      const home = yield* homeOf(options.home)
      const project = yield* projectOf(options, home)
      return isolatedApp({
        home,
        mode: "test",
        project,
        webPort: options.webPort ?? null,
        ...(options.clis === undefined ? {} : { clis: options.clis }),
        scripted: {
          hub,
          pace: 0,
          ...(options.conversations === undefined ? {} : { conversations: options.conversations }),
        },
        vault: "memory",
        reloading: Layer.merge(
          options.loader ?? DynamicImportLoader.layer,
          options.dev ?? DevChannel.none,
        ),
      })
    }),
  )
  return HttpRouter.serve(app, { disableLogger: true, disableListenLog: true }).pipe(
    Layer.provideMerge(
      Layer.mergeAll(
        Layer.succeed(ClaudeCodeCalls, { opened: hub.opened }),
        Layer.succeed(Scripted, hub),
      ),
    ),
    Layer.provideMerge(Layer.mergeAll(NodeHttpServer.layerTest, NodeServices.layer)),
    Layer.orDie,
  )
}

/**
 * The header that carries the access token of the app under test (`AccessToken`), as a program
 * sends it: what every RPC asks for. The web interface offers it as a WebSocket subprotocol.
 */
export const accessHeaders: Effect.Effect<{ readonly authorization: string }, never, AccessToken> =
  Effect.gen(function* () {
    const access = yield* AccessToken
    return { authorization: `Bearer ${Redacted.value(access.value)}` }
  })

/**
 * The client transport of the web interface: WebSocket + JSON at `path` of the test server, from
 * the app's own `Origin` as the browser sends it (`LocalOnly` refuses a WebSocket without one, or
 * from another port), with the app's access token.
 */
const protocolAt = (path: string) =>
  Layer.unwrap(
    Effect.gen(function* () {
      const address = yield* HttpServer.addressFormattedWith((url) => Effect.succeed(url))
      const access = yield* accessHeaders
      return RpcClient.layerProtocolSocket().pipe(
        Layer.provide(
          NodeSocket.layerWebSocket(`${address.replace(/^http/, "ws")}${path}`, {
            headers: { origin: address, ...access },
          }),
        ),
        Layer.provide(RpcSerialization.layerJson),
      )
    }),
  )

/** A client of `group` at `path`, open until the scope closes. */
const clientAt = <R extends Rpc.Any>(path: string, group: RpcGroup.RpcGroup<R>) =>
  Effect.gen(function* () {
    const protocol = yield* Layer.build(protocolAt(path))
    return yield* RpcClient.make(group).pipe(Effect.provide(protocol))
  })

/**
 * Puts the fake secret `name` of `owner` (a plugin's id, or `mine`) in the vault of the app under
 * test, as I would on its page; `value: null` takes it away. It may go to any address of this
 * machine, and to the `destinations` given.
 */
export const saveSecret = (secret: {
  readonly owner: string
  readonly name: string
  readonly value: string | null
  readonly destinations?: ReadonlyArray<string>
  readonly claude?: boolean
  readonly ask?: boolean
}): Effect.Effect<void, never, Keeper> =>
  Effect.gen(function* () {
    const { theatre } = yield* Keeper
    if (theatre === null) return yield* Effect.die(new Error("This vault is not a test's."))
    const { owner, name, value } = secret
    if (value === null) return yield* theatre.drop(owner, name)
    yield* theatre.put({
      owner,
      name,
      value,
      from: null,
      destinations: secret.destinations ?? [],
      claude: secret.claude ?? false,
      ask: secret.ask ?? false,
    })
  })

/** Approves what a script asks of my secrets, as I would on the vault's page. */
export const approveSecretUse = (use: SecretUse): Effect.Effect<void, never, Keeper> =>
  Effect.gen(function* () {
    const { theatre } = yield* Keeper
    if (theatre === null) return yield* Effect.die(new Error("This vault is not a test's."))
    yield* theatre.approveUse(use)
  })

/** A client of every core RPC, as the web interface holds it. */
export const coreClient: Effect.Effect<
  RpcClient.FromGroup<typeof CoreRpcs, RpcClientError.RpcClientError>,
  never,
  Scope.Scope | HttpServer.HttpServer | AccessToken
> = clientAt(CORE_RPC_PATH, CoreRpcs)

/** The RPCs of a plugin's handle, `never` when it has none. */
type RpcsOfPlugin<H> = H extends { readonly rpcs: RpcGroup.RpcGroup<infer R> } ? R : never

/** A client of the RPCs of the plugin `plugin` (its handle), on its own WebSocket. */
export const pluginClient = <H extends { readonly id: string; readonly rpcs: RpcGroup.Any }>(
  plugin: H,
): Effect.Effect<
  RpcClient.RpcClient<RpcsOfPlugin<H>, RpcClientError.RpcClientError>,
  never,
  Scope.Scope | HttpServer.HttpServer | AccessToken
> => clientAt(pluginRpcPath(plugin.id), plugin.rpcs as RpcGroup.RpcGroup<RpcsOfPlugin<H>>)
