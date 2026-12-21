import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { createServer } from "node:http"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { definePlugin } from "@daive/sdk/plugin"
import { defineServerPlugin, LoopbackGate, PluginContext } from "@daive/sdk/server"
import { Effect, Layer } from "effect"

/** What the plugin writes once its door is open: where it is, for the test to knock. */
export const GATE_FILE = "gate.json"

/**
 * A local service of its own, as a plugin would run one: a page on a Unix socket (in a short
 * temporary folder, a socket's path being short), which says the path and the cookies it got.
 */
const service = Effect.acquireRelease(
  Effect.callback<{ readonly socket: string; readonly close: () => void }>((resume) => {
    const folder = mkdtempSync(join(tmpdir(), "gk-"))
    const socket = join(folder, "s.sock")
    const server = createServer((incoming, answer) => {
      answer.writeHead(200, { "content-type": "application/json" })
      answer.end(JSON.stringify({ path: incoming.url, cookie: incoming.headers.cookie ?? null }))
    })
    server.listen(socket, () =>
      resume(
        Effect.succeed({
          socket,
          close: () => {
            server.close()
            server.closeAllConnections()
            rmSync(folder, { recursive: true, force: true })
          },
        }),
      ),
    )
  }),
  ({ close }) => Effect.sync(close),
)

/** The plugin `gatekeeper`: its service behind a door, opened in its layer, closed with it. */
export default defineServerPlugin(definePlugin("gatekeeper", {}), {
  layer: Layer.effectDiscard(
    Effect.gen(function* () {
      const context = yield* PluginContext
      const gates = yield* LoopbackGate
      const { socket } = yield* service
      const gate = yield* Effect.orDie(gates.open({ upstream: socket, cookies: ["keep-*"] }))
      writeFileSync(
        join(context.dataDirectory, GATE_FILE),
        JSON.stringify({ url: gate.url, port: gate.port, secret: gate.secret }),
      )
    }),
  ),
})
