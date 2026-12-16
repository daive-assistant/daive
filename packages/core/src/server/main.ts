import { createServer } from "node:http"
import { NodeHttpServer, NodeRuntime, NodeServices } from "@effect/platform-node"
import { Config, Console, Effect, Layer, Option } from "effect"
import { HttpRouter } from "effect/http"
import { loadProject, type ProjectDescriptor } from "../project/index.ts"
import { makeApp, WebDist } from "./app/index.ts"
import {
  AppInfo,
  ChildEnvFromProcess,
  checkStateRoot,
  DaiveConfig,
  Home,
} from "./platform/index.ts"
import { DynamicImportLoader } from "./plugins/index.ts"

/**
 * The adapters of the real Daive, composed here and nowhere else: plugins imported from their
 * files, the children's environment taken from this process's through its allow-lists, and the
 * mode `production`.
 */
const RealAdapters = (config: DaiveConfig, project: ProjectDescriptor) =>
  Layer.mergeAll(
    DynamicImportLoader.layer,
    ChildEnvFromProcess,
    AppInfo.layerFrom({
      mode: "production",
      project: { name: project.name, root: project.root },
      port: config.port,
    }),
  )

/**
 * The real Daive: the project `DAIVE_PROJECT` names (the folder it is started in without it), its
 * home (`DAIVE_HOME`, the project's `.daive` without it) held by this process alone, the real
 * adapters, and the built web interface when `DAIVE_WEB_DIST` names it (one process, one port).
 * Without it, a launcher serves the interface and forwards the RPCs here, on the
 * `DAIVE_SERVER_PORT` both are given.
 *
 * Before anything is made: a folder that is no project is refused in the project's own words, and
 * so is a home a sandbox seeded, or one inside the project that git would commit (`StateRoot.ts`).
 *
 * Started as a process, never imported.
 */
const Main = Layer.unwrap(
  Effect.gen(function* () {
    const config = yield* DaiveConfig
    // Loaded once, before anything is built: every reader is handed the project's one list.
    const project = yield* loadProject(config.project).pipe(Effect.provide(NodeServices.layer))
    yield* checkStateRoot(project.root, config.home).pipe(Effect.provide(NodeServices.layer))
    return HttpRouter.serve(
      Layer.mergeAll(
        makeApp({
          home: Home.exclusive(config.home),
          adapters: RealAdapters(config, project),
          plugins: project.plugins,
          webPort: Option.getOrNull(config.webPort),
        }),
        WebDist(config.webDist),
      ),
    ).pipe(
      Layer.provide(NodeServices.layer),
      // Loopback only: see `LocalOnly`.
      Layer.provide(
        NodeHttpServer.layerConfig(createServer, {
          host: Config.succeed("127.0.0.1"),
          port: Config.succeed(config.port),
        }),
      ),
    )
  }).pipe(
    Effect.catchTag(["ProjectRefused", "StateRootRefused"], (refused) =>
      Effect.gen(function* () {
        yield* Console.error(refused.message)
        return yield* Effect.sync(() => process.exit(1))
      }),
    ),
    Effect.orDie,
  ),
)

NodeRuntime.runMain(Layer.launch(Main))
