import { createServer } from "node:http"
import {
  DynamicImportLoader,
  loadProject,
  ProjectFolder,
  useIsolatedUserHome,
  WebDist,
} from "@daive/core/composition"
import { coreCatalogs, SANDBOX_RPC_PATH, SandboxRpcs } from "@daive/sdk/contracts"
import { CatalogRegistry } from "@daive/sdk/i18n"
import { NodeHttpServer, NodeRuntime, NodeServices, NodeSocket } from "@effect/platform-node"
import { Console, Context, Deferred, Effect, FileSystem, Layer, Option, Schema } from "effect"
import { HttpRouter, HttpServer } from "effect/http"
import { RpcClient, RpcSerialization } from "effect/rpc"
import { resolveHome } from "./home.ts"
import {
  type HappenOptions,
  listSeeds,
  loadSandboxPlugins,
  parseSandboxCommand,
  RESTART_EXIT_CODE,
  resolveSeed,
  SandboxApp,
  type SandboxOptions,
  SandboxUsageError,
  seedsFolderOf,
} from "./server/index.ts"

/**
 * The sandbox: the real Daive of a project (`DAIVE_PROJECT`, the folder it is started in without
 * it) on a home of its own, with a scripted Claude Code, the plugins' sandbox entries (seeds,
 * cues, conversations) and its faults, on `127.0.0.1` only. `daive sandbox` starts it beside the
 * web interface. With `--json`, one line says where it is once it listens:
 * `{"url","port","home","pid"}`. `happen <cue>` sends a cue to one that runs.
 *
 * Options: `--port <n>` (0, the default, takes a free one), `--home <folder>` (checked: never the
 * person's own folders, a project nor a real Daive's state), `--keep` (the home stays when it
 * stops), `--json`, `--web-dist <folder>` (serves the built interface too), `--web-port <n>` (the
 * port another server serves its interface on, whose pages may call it), `--seed <name>` (what a
 * new home is seeded with), `--pace <ms>` (of the scripted Claude Code), `--restart-file <file>`
 * (lets the Devtools start it again on another seed: see `RESTART_EXIT_CODE`).
 */

/** The command of this process, or why it cannot be. */
const commandOf = (args: ReadonlyArray<string>) =>
  Effect.try({
    try: () => parseSandboxCommand(args),
    catch: (error) =>
      error instanceof SandboxUsageError
        ? error
        : new SandboxUsageError({ message: String(error) }),
  })

const serve = (options: SandboxOptions) =>
  Effect.gen(function* () {
    // The home first, checked against the person's own folders while this process still knows
    // them; then it is this process's home too, before the project and its plugins are loaded.
    const home = yield* resolveHome({ given: options.home, keep: options.keep }).pipe(
      Effect.mapError((refused) => new SandboxUsageError({ message: refused.message })),
    )
    yield* Effect.sync(() => useIsolatedUserHome(home.directory))
    const project = yield* loadProject(yield* ProjectFolder).pipe(
      Effect.mapError((refused) => new SandboxUsageError({ message: refused.message })),
    )
    const seedsFolder = seedsFolderOf(project.root)
    const seed = yield* resolveSeed(seedsFolder, options.seed)
    const seeds = yield* listSeeds(seedsFolder)
    const plugins = yield* loadSandboxPlugins(project.plugins).pipe(
      Effect.mapError((failed) => new SandboxUsageError({ message: failed.message })),
      Effect.provide(DynamicImportLoader.layer),
    )
    const fs = yield* FileSystem.FileSystem
    const restartFile = options.restartFile
    const restarting = yield* Deferred.make<void>()
    const { app } = SandboxApp({
      home: home.directory,
      exclusive: true,
      project,
      plugins,
      pace: options.pace,
      seed,
      seeds,
      port: options.port === 0 ? null : options.port,
      webPort: options.webPort,
      restart:
        restartFile === null
          ? null
          : (next) =>
              fs.writeFileString(restartFile, `${JSON.stringify({ seed: next })}\n`).pipe(
                Effect.catch((error) => Effect.logError("The restart could not be asked", error)),
                Effect.andThen(Deferred.succeed(restarting, undefined)),
              ),
    })

    const server = HttpRouter.serve(
      Layer.mergeAll(app, WebDist(Option.fromNullishOr(options.webDist))),
      { disableListenLog: true },
    ).pipe(
      Layer.provide(NodeServices.layer),
      // Loopback only: see `LocalOnly`.
      Layer.provideMerge(
        NodeHttpServer.layer(createServer, { port: options.port, host: "127.0.0.1" }),
      ),
    )
    const built = yield* Layer.build(server)
    const { address } = Context.get(built, HttpServer.HttpServer)
    const port = address._tag === "UnixPathAddress" ? 0 : address.port
    const started = {
      url: `http://localhost:${port}`,
      port,
      home: home.directory,
      pid: process.pid,
    }
    if (options.json) {
      yield* Console.log(JSON.stringify(started))
    } else {
      yield* Console.log(`Sandbox on ${started.url}, home ${started.home}`)
      if (home.temporary && !options.keep) {
        yield* Console.log("  the home goes when the sandbox stops (--keep keeps it)")
      }
    }
    // Until the process is stopped, or a restart is asked: the scope then closes the server and
    // removes a temporary home.
    yield* Deferred.await(restarting)
    return "restart" as const
  }).pipe(Effect.scoped)

/** What a launcher's run file says (`.daive-sandbox.json` of `daive sandbox`): where it listens. */
const RunFile = Schema.Struct({ url: Schema.String })

/** The address of the sandbox whose launcher wrote `state`. */
const runningUrl = (state: string | null) =>
  Effect.gen(function* () {
    if (state === null) {
      return yield* new SandboxUsageError({
        message:
          "happen needs the sandbox it speaks to: --url, or --state with its launcher's file.",
      })
    }
    const fs = yield* FileSystem.FileSystem
    const text = yield* fs.readFileString(state).pipe(
      Effect.mapError(
        () =>
          new SandboxUsageError({
            message: `No sandbox runs there (no ${state}): start one with daive sandbox, or give --url.`,
          }),
      ),
    )
    const read = yield* Schema.decodeUnknownEffect(Schema.fromJsonString(RunFile))(text).pipe(
      Effect.mapError(() => new SandboxUsageError({ message: `${state} cannot be read.` })),
    )
    return read.url
  })

/** How long `happen` waits for the sandbox, the cue's own work included. */
const HAPPEN_TIMEOUT = "30 seconds"

const happen = (options: HappenOptions) =>
  Effect.gen(function* () {
    const url = (options.url ?? (yield* runningUrl(options.state))).replace(/\/+$/, "")
    const args =
      options.args === null
        ? undefined
        : yield* Effect.try({
            try: (): unknown => JSON.parse(options.args ?? "null"),
            catch: () =>
              new SandboxUsageError({ message: `--args takes JSON, not ${options.args}.` }),
          })
    // From the sandbox's own origin, as its pages call it: `LocalOnly` lets nothing else in.
    const protocol = RpcClient.layerProtocolSocket().pipe(
      Layer.provide(
        NodeSocket.layerWebSocket(`${url.replace(/^http/, "ws")}${SANDBOX_RPC_PATH}`, {
          headers: { origin: url },
        }),
      ),
      Layer.provide(RpcSerialization.layerJson),
    )
    // Built in this scope: the socket stays open until the cue is answered.
    const client = yield* RpcClient.make(SandboxRpcs).pipe(
      Effect.provide(yield* Layer.build(protocol)),
    )
    const registry = new CatalogRegistry()
    for (const catalog of coreCatalogs) registry.register(catalog)
    yield* client
      .Happen(args === undefined ? { cue: options.cue } : { cue: options.cue, args })
      .pipe(
        Effect.matchEffect({
          onSuccess: () => Console.log(`${options.cue}: done`),
          onFailure: (error) =>
            Effect.fail(
              new SandboxUsageError({
                message:
                  error._tag === "Refused" ? registry.render(error.message, "en") : String(error),
              }),
            ),
        }),
        // A sandbox that stopped leaves the client trying again: say so rather than wait forever.
        Effect.timeoutOrElse({
          duration: HAPPEN_TIMEOUT,
          orElse: () =>
            Effect.fail(
              new SandboxUsageError({
                message: `No answer from the sandbox at ${url}: is it running?`,
              }),
            ),
        }),
      )
  }).pipe(Effect.scoped)

const program = Effect.gen(function* () {
  const command = yield* commandOf(process.argv.slice(2))
  if (command._tag === "Happen") return yield* happen(command.options)
  // It serves until it is stopped, or until a restart is asked, once its home is gone.
  const ended = yield* serve(command.options)
  if (ended === "restart") process.exit(RESTART_EXIT_CODE)
}).pipe(
  Effect.catchTag("SandboxUsageError", (error) =>
    Effect.gen(function* () {
      yield* Console.error(error.message)
      process.exitCode = 1
    }),
  ),
  Effect.provide(NodeServices.layer),
)

NodeRuntime.runMain(program)
