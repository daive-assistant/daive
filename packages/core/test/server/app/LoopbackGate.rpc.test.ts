import { readFileSync } from "node:fs"
import { request } from "node:http"
import { join } from "node:path"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import { Effect, Exit, FileSystem, Layer, Scope } from "effect"
import { TestApp } from "../../../src/testing/index.ts"
import { GATE_FILE } from "../../fixtures/plugins/gatekeeper/src/server/index.ts"
import { FIXTURE_PLUGINS } from "../../helpers.ts"

/** Where the plugin's door is, as it wrote it. */
interface Door {
  readonly url: string
  readonly port: number
  readonly secret: string
}

/** A GET of `path` on the door's port, with `headers`: its status and its body. */
const get = (port: number, path: string, headers: Readonly<Record<string, string>> = {}) =>
  Effect.callback<{ readonly status: number; readonly body: string }, Error>((resume) => {
    const out = request({ host: "127.0.0.1", port, path, headers, agent: false }, (answer) => {
      let body = ""
      answer.on("data", (chunk: Buffer) => {
        body += chunk.toString("utf8")
      })
      answer.on("end", () => resume(Effect.succeed({ status: answer.statusCode ?? 0, body })))
    })
    out.on("error", (error) => resume(Effect.fail(error)))
    out.end()
  })

describe("a plugin's door (LoopbackGate)", () => {
  it.live(
    "puts the plugin's local service behind 127.0.0.1, and closes with the plugin",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const home = yield* fs.makeTempDirectoryScoped({ prefix: "daive-gate-" })
        const app = yield* Scope.make()
        yield* Layer.buildWithScope(
          TestApp({ home, plugins: [join(FIXTURE_PLUGINS, "gatekeeper")] }),
          app,
        )
        const door = JSON.parse(
          readFileSync(join(home, "data", "gatekeeper", GATE_FILE), "utf8"),
        ) as Door
        assert.strictEqual(door.url, `http://127.0.0.1:${door.port}/${door.secret}/`)

        const passed = yield* get(door.port, `/${door.secret}/page?x=1`, {
          cookie: "keep-me=1; daive=2",
        })
        assert.strictEqual(passed.status, 200)
        assert.deepStrictEqual(JSON.parse(passed.body), { path: "/page?x=1", cookie: "keep-me=1" })
        assert.strictEqual((yield* get(door.port, "/page")).status, 404)

        // The plugin's scope closes with the app: its door with it.
        yield* Scope.close(app, Exit.void)
        const refused = yield* Effect.flip(get(door.port, `/${door.secret}/page`))
        assert.match(String(refused), /ECONNREFUSED/)
      }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
    60_000,
  )
})
