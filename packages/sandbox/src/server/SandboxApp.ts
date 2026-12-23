import {
  type CoreServices,
  type HomeFileTooNew,
  type IsolatedAppOptions,
  isolatedApp,
  LocalZone,
  type PlatformServices,
  type ProjectDescriptor,
  ScriptedHub,
  SystemZone,
} from "@daive/core/composition"
import type { SeedInfo } from "@daive/sdk/contracts"
import { Clock, Effect, Layer, type Redacted } from "effect"
import type { HttpRouter } from "effect/http"
import type { HeavyShape } from "./coreSeeds.ts"
import { SandboxRpcServer } from "./rpc/SandboxRpcServer.ts"
import { SandboxClock } from "./SandboxClock.ts"
import { SandboxFaults, SocketFaultMiddleware } from "./SandboxFaults.ts"
import { isSeeded, markHome } from "./SandboxFile.ts"
import type { LoadedSandboxPlugin } from "./SandboxPlugins.ts"
import { SandboxWorld } from "./SandboxWorld.ts"
import { copySeedFiles, type Seed, writeHeavySeed, writePresenceSeed } from "./SeedFiles.ts"
import { Seeds } from "./Seeds.ts"

export interface SandboxAppOptions {
  /** A checked home (`resolveHome`). */
  readonly home: string
  /** Hold the home alone (`server.pid`): a sandbox process does, a test does not need to. */
  readonly exclusive: boolean
  /** The project it runs: its plugins are the app's. */
  readonly project: ProjectDescriptor
  /** Those of its plugins whose sandbox entry was loaded (`loadSandboxPlugins`). */
  readonly plugins: ReadonlyArray<LoadedSandboxPlugin>
  /** Milliseconds before each scripted step. */
  readonly pace: number
  /** What a new home is seeded with (`resolveSeed`). */
  readonly seed: Seed
  /** How long a past the base `heavy` writes: `HEAVY` when absent (the bench's test makes it short). */
  readonly heavy?: HeavyShape
  /** Every seed a new sandbox can start from, for `ListSandboxInfo`; the bases alone when absent. */
  readonly seeds?: ReadonlyArray<SeedInfo>
  /** Its access token (`AccessToken`): its launcher's, or the test's; a new one when missing. */
  readonly access?: Redacted.Redacted<string>
  /** The port its server listens on, when it is chosen before (`null`: once it listens). */
  readonly port?: number | null
  /** The port another server serves its interface on, whose pages may call it. */
  readonly webPort?: number | null
  /** Where its secrets are kept: the vault file of its home (the default), or memory (tests). */
  readonly vault?: "file" | "memory"
  /** The port the vault's own page is served on (0 takes a free one); none without. */
  readonly vaultPort?: number | null
  /**
   * Starts the sandbox again on a new home seeded with `seed` (`RestartSandbox`): the launcher's;
   * without, a restart is refused.
   */
  readonly restart?: ((seed: string) => Effect.Effect<void>) | null
  /**
   * How its plugins are imported and whether its launcher watches it (`isolatedApp`'s
   * `reloading`): `daive sandbox --watch` reloads a plugin without a restart. Its fakes are
   * mounted once, at start, whatever this says.
   */
  readonly reloading?: IsolatedAppOptions["reloading"]
}

/**
 * A whole sandbox but its HTTP server: the real app (`isolatedApp`: a home of its own, an isolated
 * child environment with the plugins' fake programs (`clis`), a scripted Claude Code with the plugins' conversations, `LocalOnly` on every
 * route), the routes of `SandboxRpcs`, the faults, the plugins' fake remotes (each on a server of
 * its own, on `127.0.0.1`), and the seeds of a new home. The home is
 * marked as a sandbox's before anything is written there, and a new one gets the seed's `files/`
 * (and `heavy`'s long past) before any service reads it. Every service reads the sandbox's clock
 * (`SandboxClock`), which a cue moves on (`core/clock`). A plugin's seed is given `heavy` as
 * `ready` (`pluginProfileOf`). `HttpRouter.serve` it on a server of its own.
 */
export const SandboxApp = (
  options: SandboxAppOptions,
): {
  readonly app: Layer.Layer<CoreServices, HomeFileTooNew, HttpRouter.HttpRouter | PlatformServices>
  readonly hub: ScriptedHub
} => {
  const hub = new ScriptedHub()
  const faults = SandboxFaults.layer({
    hub,
    remotes: options.plugins.flatMap(({ id, entry }) => (entry.remote === undefined ? [] : [id])),
  })
  const app = Layer.unwrap(
    Effect.gen(function* () {
      yield* markHome(options.home, options.project.root)
      const fresh = !(yield* isSeeded(options.home))
      // Its clock, moved on as far as it was on this home: what every service reads as now.
      const clock = yield* SandboxClock.open(options.home)
      const world = SandboxWorld.layer({
        plugins: options.plugins,
        hub,
        pace: options.pace,
        profile: options.seed.base,
        ...(options.seeds === undefined ? {} : { seeds: options.seeds }),
        restart: options.restart ?? null,
        clock,
      })
      const extraRoutes = Layer.mergeAll(
        SandboxRpcServer,
        SocketFaultMiddleware,
        Seeds({
          plugins: options.plugins,
          profile: options.seed.base,
          seed: options.seed.name,
          cues: options.seed.cues,
          repos: options.seed.repos,
        }),
      ).pipe(Layer.provide(world), Layer.provide(faults))
      // `heavy`'s long past, as files the services read when they open them.
      if (options.seed.base === "heavy" && fresh) {
        yield* writeHeavySeed(options.home, yield* Clock.currentTimeMillis, options.heavy)
      }
      // When Daive ran these two weeks, in the machine's zone, read by the clock as it opens.
      if (options.seed.base !== "empty" && fresh) {
        const zone = yield* Effect.gen(function* () {
          return yield* (yield* LocalZone).now
        }).pipe(Effect.provide(SystemZone))
        yield* writePresenceSeed(options.home, yield* Clock.currentTimeMillis, zone)
      }
      if (options.seed.files !== null && fresh) {
        yield* copySeedFiles(options.seed.files, options.home)
      }
      return isolatedApp({
        home: options.home,
        exclusive: options.exclusive,
        mode: "sandbox",
        project: options.project,
        port: options.port ?? null,
        webPort: options.webPort ?? null,
        ...(options.access === undefined ? {} : { access: options.access }),
        scripted: {
          hub,
          pace: options.pace,
          conversations: options.plugins.flatMap(({ entry }) => entry.conversations ?? []),
        },
        vault: options.vault ?? "file",
        vaultPort: options.vaultPort ?? null,
        clis: options.plugins.flatMap(({ entry }) => entry.clis ?? []),
        ...(options.reloading === undefined ? {} : { reloading: options.reloading }),
        extraRoutes,
        // Below every service, and handed to the HTTP server with them: the fibers of its RPCs
        // read this time too.
      }).pipe(Layer.provideMerge(Layer.succeed(Clock.Clock, clock.clockOf(yield* Clock.Clock))))
    }),
  )
  return { app, hub }
}
