import { createServer } from "node:http"
import {
  ACCESS_PIPE_FLAG,
  DynamicImportLoader,
  devAdaptersOf,
  linkOf,
  loadProject,
  makeAccessToken,
  ProjectFolder,
  takeAccessToken,
  useIsolatedUserHome,
  WebDist,
} from "@daive/core/composition"
import { coreCatalogs, SANDBOX_RPC_PATH, SandboxRpcs } from "@daive/sdk/contracts"
import { CatalogRegistry } from "@daive/sdk/i18n"
import { NodeHttpServer, NodeRuntime, NodeServices, NodeSocket } from "@effect/platform-node"
import {
  Console,
  Context,
  Deferred,
  Effect,
  FileSystem,
  Layer,
  Option,
  Redacted,
  Schema,
} from "effect"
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
 * `{"url","port","home","pid"}`, and `access`, its access token, when it made its own.
 * `happen <cue>` sends a cue to one that runs.
 *
 * Its access token (`AccessToken`) is the one its launcher made for the run, read from the pipe
 * the launcher handed it (`takeAccessToken`, with `ACCESS_PIPE_FLAG`) before anything else is
 * done, so that a page it opened stays in across a restart; without one, it makes its own and says
 * the link that opens it.
 *
 * Options: `--port <n>` (0, the default, takes a free one), `--home <folder>` (checked: never the
 * person's own folders, a project nor a real Daive's state), `--keep` (the home stays when it
 * stops), `--json`, `--web-dist <folder>` (serves the built interface too), `--web-port <n>` (the
 * port another server serves its interface on, whose pages may call it), `--vault-port <n>` (the
 * vault's own page, a free port without), `--seed <name>` (what a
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

/** The launcher's token, read once from the pipe it handed this process, before anything else. */
const given = await takeAccessToken()

/**
 * Whether its launcher watches it (`daive sandbox --watch`): it opened the IPC channel, over which
 * it asks for a plugin to be reloaded rather than the sandbox started again.
 */
const watched = typeof process.send === "function"

const serve = (options: SandboxOptions) =>
  Effect.gen(function* () {
    const access = given ?? makeAccessToken()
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
      vaultPort: options.vaultPort,
      access,
      // Its fakes stay as they were mounted (`loadSandboxPlugins`): only the app's plugins renew.
      reloading: devAdaptersOf(project, watched),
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
    // Its launcher has the token and says the link; a sandbox started alone says it here.
    const own = given === null
    if (options.json) {
      yield* Console.log(
        JSON.stringify(own ? { ...started, access: Redacted.value(access) } : started),
      )
    } else {
      yield* Console.log(
        `Sandbox on ${own ? linkOf(started.url, access) : started.url}, home ${started.home}`,
      )
      if (home.temporary && !options.keep) {
        yield* Console.log("  the home goes when the sandbox stops (--keep keeps it)")
      }
    }
    // Until the process is stopped, or a restart is asked: the scope then closes the server and
    // removes a temporary home.
    yield* Deferred.await(restarting)
    return "restart" as const
  }).pipe(Effect.scoped)

/**
 * What a launcher's run file says (`.daive-sandbox.json` of `daive sandbox`): where it listens, and
 * the file that holds its access token.
 */
const RunFile = Schema.Struct({ url: Schema.String, accessFile: Schema.optional(Schema.String) })

/** The address of the sandbox whose launcher wrote `state`, and where its token is. */
const runningOf = (state: string | null) =>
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
    return { url: read.url, accessFile: read.accessFile ?? null }
  })

/** The token in `file`, which the sandbox's launcher wrote for its run. */
const tokenIn = (file: string | null) =>
  Effect.gen(function* () {
    if (file === null) {
      return yield* new SandboxUsageError({
        message:
          "happen needs the sandbox's access token: --state with its launcher's file, or --access-file with --url.",
      })
    }
    const fs = yield* FileSystem.FileSystem
    const token = yield* fs.readFileString(file).pipe(
      Effect.map((text) => text.trim()),
      Effect.mapError(
        () =>
          new SandboxUsageError({
            message: `The sandbox's access token cannot be read in ${file}: is it still running?`,
          }),
      ),
    )
    return Redacted.make(token)
  })

/** How long `happen` waits for the sandbox, the cue's own work included. */
const HAPPEN_TIMEOUT = "30 seconds"

const happen = (options: HappenOptions) =>
  Effect.gen(function* () {
    const running =
      options.url === null
        ? yield* runningOf(options.state)
        : { url: options.url, accessFile: options.accessFile }
    const url = running.url.replace(/\/+$/, "")
    const token = yield* tokenIn(running.accessFile)
    const args =
      options.args === null
        ? undefined
        : yield* Effect.try({
            try: (): unknown => JSON.parse(options.args ?? "null"),
            catch: () =>
              new SandboxUsageError({ message: `--args takes JSON, not ${options.args}.` }),
          })
    // From the sandbox's own origin, as its pages call it, with its run's token: `LocalOnly`
    // lets nothing else in.
    const protocol = RpcClient.layerProtocolSocket().pipe(
      Layer.provide(
        NodeSocket.layerWebSocket(`${url.replace(/^http/, "ws")}${SANDBOX_RPC_PATH}`, {
          headers: { origin: url, authorization: `Bearer ${Redacted.value(token)}` },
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
  // The launcher's flag was for `takeAccessToken`: the person's options are the rest.
  const command = yield* commandOf(process.argv.slice(2).filter((arg) => arg !== ACCESS_PIPE_FLAG))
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
