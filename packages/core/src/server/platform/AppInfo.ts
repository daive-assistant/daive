import type { AppMode } from "@daive/sdk/contracts"
import { Clock, Context, Effect, FileSystem, Layer, Schema } from "effect"
import { CORE_PACKAGE } from "./Config.ts"
import { Home } from "./Home.ts"

/** What this server is: how it runs, which version, for which project, on which home and port. */
export class AppInfo extends Context.Service<
  AppInfo,
  {
    readonly mode: AppMode
    readonly version: string
    /** The project it runs: its name, as its config says, and its folder. */
    readonly project: { readonly name: string; readonly root: string }
    readonly home: string
    /** The port it listens on, `null` when chosen once it listens. */
    readonly port: number | null
    /** When it started, epoch milliseconds. */
    readonly startedAt: number
  }
>()("@daive/core/server/platform/AppInfo") {
  /**
   * The server's own information: its version from the core's own `package.json` (`unknown` if
   * it cannot be read), its home from `Home`, its project and its port from the composition root.
   */
  static readonly layerFrom = (options: {
    readonly mode: AppMode
    readonly project: { readonly name: string; readonly root: string }
    readonly port?: number | null
  }): Layer.Layer<AppInfo, never, Home | FileSystem.FileSystem> =>
    Layer.effect(
      AppInfo,
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const home = yield* Home
        const version = yield* fs.readFileString(CORE_PACKAGE).pipe(
          Effect.flatMap(Schema.decodeUnknownEffect(Schema.fromJsonString(PackageVersion))),
          Effect.map((pkg) => pkg.version),
          Effect.orElseSucceed(() => "unknown"),
        )
        return AppInfo.of({
          mode: options.mode,
          version,
          project: { name: options.project.name, root: options.project.root },
          home: home.directory,
          port: options.port ?? null,
          startedAt: yield* Clock.currentTimeMillis,
        })
      }),
    )
}

const PackageVersion = Schema.Struct({ version: Schema.String })
