import { createServer } from "node:http"
import { join } from "node:path"
import { parseArgs } from "node:util"
import {
  isolatedApp,
  loadProject,
  ProjectFolder,
  SANDBOX_MARKER_FILE,
  WebDist,
} from "@daive/core/composition"
import { NodeHttpServer, NodeRuntime, NodeServices } from "@effect/platform-node"
import { Console, Context, Effect, FileSystem, Layer, Option, Schema } from "effect"
import { HttpRouter, HttpServer } from "effect/http"
import { resolveHome } from "./home.ts"

/**
 * The sandbox: the real Daive of a project (`DAIVE_PROJECT`, the folder it is started in without
 * it) on a home of its own, on `127.0.0.1` only. `daive sandbox` starts it beside the web
 * interface. With `--json`, one line says where it is once it listens:
 * `{"url","port","home","pid"}`.
 *
 * Options: `--port <n>` (0, the default, takes a free one), `--home <folder>` (checked: never the
 * person's own folders nor a project), `--keep` (the home stays when it stops), `--json`,
 * `--web-dist <folder>` (serves the built interface too), `--web-port <n>` (the port another server
 * serves its interface on, whose pages may call it).
 */

/** What a sandbox was started with, or why it was not. */
class SandboxUsageError extends Schema.TaggedError<SandboxUsageError>()("SandboxUsageError", {
  message: Schema.String,
}) {}

interface SandboxOptions {
  readonly port: number
  readonly home: string | null
  readonly keep: boolean
  readonly json: boolean
  readonly webDist: string | null
  readonly webPort: number | null
}

const optionsOf = (args: ReadonlyArray<string>): Effect.Effect<SandboxOptions, SandboxUsageError> =>
  Effect.try({
    try: () => {
      const { values } = parseArgs({
        args: [...args],
        options: {
          port: { type: "string" },
          home: { type: "string" },
          keep: { type: "boolean" },
          json: { type: "boolean" },
          "web-dist": { type: "string" },
          "web-port": { type: "string" },
        },
        strict: true,
        allowPositionals: false,
      })
      const port = values.port === undefined ? 0 : Number(values.port)
      if (!Number.isInteger(port) || port < 0 || port > 65535) {
        throw new Error(`--port takes a port number, not ${values.port}.`)
      }
      const webPort = values["web-port"] === undefined ? null : Number(values["web-port"])
      if (webPort !== null && (!Number.isInteger(webPort) || webPort <= 0 || webPort > 65535)) {
        throw new Error(`--web-port takes a port number, not ${values["web-port"]}.`)
      }
      return {
        port,
        webPort,
        home: values.home ?? null,
        keep: values.keep ?? false,
        json: values.json ?? false,
        webDist: values["web-dist"] ?? null,
      }
    },
    catch: (error) =>
      new SandboxUsageError({ message: error instanceof Error ? error.message : String(error) }),
  })

/**
 * What marks a folder as a sandbox's home: the real entry refuses a home that holds it
 * (`checkNotSandboxHome`), so that a made-up world never becomes someone's Daive.
 */
const SandboxMarker = Schema.Struct({ version: Schema.Literal(1), project: Schema.String })

const serve = (options: SandboxOptions) =>
  Effect.gen(function* () {
    const project = yield* loadProject(yield* ProjectFolder).pipe(
      Effect.mapError((refused) => new SandboxUsageError({ message: refused.message })),
    )
    const home = yield* resolveHome({ given: options.home, keep: options.keep }).pipe(
      Effect.mapError((refused) => new SandboxUsageError({ message: refused.message })),
    )
    const fs = yield* FileSystem.FileSystem
    const marker = Schema.encodeSync(Schema.fromJsonString(SandboxMarker))({
      version: 1,
      project: project.root,
    })
    yield* Effect.orDie(
      fs.writeFileString(join(home.directory, SANDBOX_MARKER_FILE), `${marker}\n`),
    )

    const server = HttpRouter.serve(
      Layer.mergeAll(
        isolatedApp({
          home: home.directory,
          exclusive: true,
          mode: "sandbox",
          project,
          port: options.port === 0 ? null : options.port,
          webPort: options.webPort,
        }),
        WebDist(Option.fromNullishOr(options.webDist)),
      ),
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
    // Until the process is stopped: the scope then closes the server and removes the home.
    return yield* Effect.never
  }).pipe(Effect.scoped)

const program = optionsOf(process.argv.slice(2)).pipe(
  Effect.flatMap(serve),
  Effect.catchTag("SandboxUsageError", (error) =>
    Effect.gen(function* () {
      yield* Console.error(error.message)
      process.exitCode = 1
    }),
  ),
  Effect.provide(NodeServices.layer),
)

NodeRuntime.runMain(program)
