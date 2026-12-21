import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { definePlugin } from "@daive/sdk/plugin"
import { ChildEnv, defineServerPlugin, PluginContext, ServedProcess } from "@daive/sdk/server"
import { Effect, Layer } from "effect"

/** What the plugin writes once its process answers: where it is, for the test to look. */
export const SERVED_INFO = "served-info.json"

/** The long process of the core's tests. */
const SERVE = fileURLToPath(new URL("../../../../served/serve.mjs", import.meta.url))

/** A short folder of its own for the socket (a socket's path is short), removed with the plugin. */
const folder = Effect.acquireRelease(
  Effect.sync(() => mkdtempSync(join(tmpdir(), "sv-"))),
  (made) => Effect.sync(() => rmSync(made, { recursive: true, force: true })),
)

/** The plugin `served`: its process started in its layer, stopped with it. */
export default defineServerPlugin(definePlugin("served", {}), {
  layer: Layer.effectDiscard(
    Effect.gen(function* () {
      const context = yield* PluginContext
      const childEnv = yield* ChildEnv
      const served = yield* ServedProcess
      const place = yield* folder
      const socket = join(place, "s.sock")
      const env = join(place, "env.json")
      const running = yield* Effect.orDie(
        served.start({
          name: "fixture",
          command: process.execPath,
          args: [SERVE, socket, "--child", "--env", env],
          env: childEnv.forScript({ DAIVE_PROBE: "yes" }),
          socket,
          health: "/healthz",
        }),
      )
      writeFileSync(
        join(context.dataDirectory, SERVED_INFO),
        JSON.stringify({ pid: running.pid, folder: place, env }),
      )
    }),
  ),
})
