/**
 * What a plugin's tests are written with: the real app on a temporary home (`TestApp`), and
 * clients of the core's and a plugin's RPCs on it; and the sandbox of a project in this process
 * (`SandboxTestApp`), with a client of its own RPCs (`sandboxClient`), to try a plugin's seed,
 * cues and scripted conversations.
 */

import {
  type CoreServices,
  DynamicImportLoader,
  loadProject,
  type ScriptedHub,
} from "@daive/core/composition"
import { type AccessToken, accessHeaders } from "@daive/core/testing"
import { isTextKey, SANDBOX_RPC_PATH, SandboxRpcs, type Text } from "@daive/sdk/contracts"
import { NodeHttpServer, NodeServices, NodeSocket } from "@effect/platform-node"
import {
  Cause,
  Context,
  Duration,
  Effect,
  FileSystem,
  Layer,
  Option,
  type Scope,
  Stream,
} from "effect"
import { HttpRouter, HttpServer } from "effect/http"
import { RpcClient, type RpcClientError, RpcSerialization } from "effect/rpc"
import {
  type HeavyShape,
  listSeeds,
  loadSandboxPlugins,
  resolveSeed,
  SandboxApp,
  seedsFolderOf,
} from "../server/index.ts"

export {
  AccessToken,
  accessHeaders,
  approveSecretUse,
  coreClient,
  HeldSessions,
  pluginClient,
  saveSecret,
  TestApp,
  type TestAppOptions,
} from "@daive/core/testing"

export type { HeavyShape } from "../server/index.ts"
export { type RemoteConformanceSpec, remoteConformance } from "./conformance.ts"
export { type FakeReceived, type ServedFake, serveFake } from "./fakes.ts"

/** The scripted Claude Code of a sandbox under test: its cues, what it opened, its pace. */
export class SandboxScripted extends Context.Service<SandboxScripted, ScriptedHub>()(
  "@daive/sandbox/testing/SandboxScripted",
) {}

export interface SandboxTestAppOptions {
  /** The folder of the project (its `daive.config.ts`) whose sandbox runs. */
  readonly project: string
  /** A home to reuse (a sandbox started again on its home); a temporary one otherwise. */
  readonly home?: string
  /** What a new home is seeded with: a base or a seed of the project. `empty` by default. */
  readonly seed?: string
  /** What `RestartSandbox` asks of its launcher; refused without. */
  readonly restart?: (seed: string) => Effect.Effect<void>
  /** How long a past the base `heavy` writes; the full one (`HEAVY`) when absent. */
  readonly heavy?: HeavyShape
  /**
   * Where its secrets are kept: in memory (the default), or in the vault file of its home, so
   * that a sandbox started again on that home still has the token its seed saved.
   */
  readonly vault?: "file" | "memory"
}

/**
 * The sandbox of a project in this process, as `daive sandbox` builds it, on an ephemeral port
 * (`NodeHttpServer.layerTest`): its home, its seeds, its plugins' sandbox entries, the routes of
 * `SandboxRpcs`, Claude Code scripted at pace 0 and secrets in memory (`vault`). Never a process of its
 * own, never the person's home. Reach it with `sandboxClient`, `coreClient` and `pluginClient`.
 */
export const SandboxTestApp = (
  options: SandboxTestAppOptions,
): Layer.Layer<CoreServices | SandboxScripted | HttpServer.HttpServer> =>
  Layer.unwrap(
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem
      const home =
        options.home ?? (yield* fs.makeTempDirectoryScoped({ prefix: "daive-sandbox-test-" }))
      const project = yield* loadProject(options.project)
      const seedsFolder = seedsFolderOf(project.root)
      const plugins = yield* loadSandboxPlugins(project.plugins).pipe(
        Effect.provide(DynamicImportLoader.layer),
      )
      const sandbox = SandboxApp({
        home,
        exclusive: false,
        project,
        plugins,
        pace: 0,
        seed: yield* resolveSeed(seedsFolder, options.seed ?? "empty"),
        seeds: yield* listSeeds(seedsFolder),
        vault: options.vault ?? "memory",
        restart: options.restart ?? null,
        ...(options.heavy === undefined ? {} : { heavy: options.heavy }),
      })
      return HttpRouter.serve(sandbox.app, { disableLogger: true, disableListenLog: true }).pipe(
        Layer.provideMerge(Layer.succeed(SandboxScripted, sandbox.hub)),
      )
    }).pipe(Effect.orDie),
  ).pipe(
    Layer.provideMerge(Layer.mergeAll(NodeHttpServer.layerTest, NodeServices.layer)),
    Layer.orDie,
  )

/**
 * A client of `SandboxRpcs` on the sandbox under test, as its Devtools hold it: WebSocket + JSON,
 * from the server's own origin, with its access token (`LocalOnly` lets nothing else in). Open
 * until the scope closes.
 */
export const sandboxClient: Effect.Effect<
  RpcClient.FromGroup<typeof SandboxRpcs, RpcClientError.RpcClientError>,
  never,
  Scope.Scope | HttpServer.HttpServer | AccessToken
> = Effect.gen(function* () {
  const address = yield* HttpServer.addressFormattedWith((url) => Effect.succeed(url))
  const access = yield* accessHeaders
  const protocol = yield* Layer.build(
    RpcClient.layerProtocolSocket().pipe(
      Layer.provide(
        NodeSocket.layerWebSocket(`${address.replace(/^http/, "ws")}${SANDBOX_RPC_PATH}`, {
          headers: { origin: address, ...access },
        }),
      ),
      Layer.provide(RpcSerialization.layerJson),
    ),
  )
  return yield* RpcClient.make(SandboxRpcs).pipe(Effect.provide(protocol))
})

/** How much of the last element a wait that failed shows, in characters. */
const LAST_SHOWN = 4_000

/**
 * The first element of `stream` that `test` accepts: what a test waits for on a `Watch…` stream.
 * It fails when none comes within `within` (30 seconds, the tests' own limit, by default), with the
 * last element that came: a wait that fails now and then on a CI runner says what it was stuck on.
 */
export const until = <A, E, R>(
  stream: Stream.Stream<A, E, R>,
  test: (a: A) => boolean,
  within: Duration.Input = "30 seconds",
) =>
  Effect.suspend(() => {
    let last: A | "nothing came" = "nothing came"
    return stream.pipe(
      Stream.filter((element) => {
        if (test(element)) return true
        last = element
        return false
      }),
      Stream.runHead,
      Effect.map(Option.getOrThrow),
      Effect.timeoutOrElse({
        duration: within,
        orElse: () => {
          const waited = Duration.format(Duration.fromInputUnsafe(within))
          const shown = (JSON.stringify(last) ?? String(last)).slice(0, LAST_SHOWN)
          return Effect.fail(new Cause.TimeoutError(`Waited ${waited}, the last one: ${shown}`))
        },
      }),
    )
  })

/**
 * The key of a `Text`, or of the `Refused` whose message it is; `null` for a literal, for anything
 * else and for nothing: a test compares keys, never a sentence.
 */
export const textKeyOf = (
  given: Text | { readonly _tag: string } | null | undefined,
): string | null => {
  if (given === null || given === undefined) return null
  if ("_tag" in given) {
    return given._tag === "Refused" && "message" in given ? textKeyOf(given.message as Text) : null
  }
  return isTextKey(given) ? given.key : null
}
