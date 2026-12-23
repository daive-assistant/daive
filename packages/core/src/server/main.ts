import { createServer } from "node:http"
import { NodeHttpServer, NodeRuntime, NodeServices } from "@effect/platform-node"
import { Config, Console, Effect, Layer, Option } from "effect"
import { HttpRouter } from "effect/http"
import { loadProject } from "../project/index.ts"
import { makeApp, WebDist } from "./app/index.ts"
import { RealAdapters } from "./app/RealAdapters.ts"
import {
  checkStateRoot,
  DaiveConfig,
  Home,
  linkOf,
  makeAccessToken,
  takeHanded,
} from "./platform/index.ts"

/**
 * The real Daive: the project `DAIVE_PROJECT` names (the folder it is started in without it), its
 * home (`DAIVE_HOME`, the project's `.daive` without it) held by this process alone, what the
 * person writes with each plugin in a folder of the project (`<project>/<id>/`), the real
 * adapters, and the built web interface when `DAIVE_WEB_DIST` names it (one process, one port).
 * Without it, a launcher serves the interface and forwards the RPCs here, on the
 * `DAIVE_SERVER_PORT` both are given.
 *
 * Before anything is made: a folder that is no project is refused in the project's own words, and
 * so is a home a sandbox seeded, or one inside the project that git would commit (`StateRoot.ts`).
 *
 * Its access token (`AccessToken`) is the one the `daive` command made for its run, read from the
 * pipe the command handed it (`takeHanded`) before anything else is done; started without one, it
 * makes its own and prints the link that opens the interface with it. The same pipe says where the
 * keeper of my secrets listens: this process never holds one.
 *
 * Started as a process, never imported: it is the one root that composes the real Claude Code
 * (`RealAdapters`).
 */
const { access: given, keeper } = await takeHanded()
const access = given ?? makeAccessToken()
/**
 * Whether a `daive` command watches this server (`dev`): it opened the IPC channel, over which it
 * asks for its plugins to be reloaded (`DevChannel`). Never under `start`.
 */
const watched = typeof process.send === "function"

const Main = Layer.unwrap(
  Effect.gen(function* () {
    const config = yield* DaiveConfig
    // Loaded once, before anything is built: every reader is handed the project's one list.
    const project = yield* loadProject(config.project).pipe(Effect.provide(NodeServices.layer))
    yield* checkStateRoot(project.root, config.home).pipe(Effect.provide(NodeServices.layer))
    if (given === null) {
      const port = Option.getOrElse(config.webPort, () => config.port)
      yield* Console.log(`Daive: open ${linkOf(`http://localhost:${port}`, access)}`)
    }
    return HttpRouter.serve(
      Layer.mergeAll(
        makeApp({
          // What the person writes with a plugin goes in the project, in git (`authoredOf`).
          home: Home.exclusive(config.home, { authored: project.root }),
          adapters: RealAdapters(config, project, watched, keeper),
          plugins: project.plugins,
          access,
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
