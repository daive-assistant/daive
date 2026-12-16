import { request } from "node:http"
import { CORE_RPC_PATH } from "@daive/sdk/contracts"
import { assert, describe, layer } from "@effect/vitest"
import { Effect, Stream } from "effect"
import { HttpServer } from "effect/http"
import { coreClient, TestApp } from "../../../src/testing/index.ts"

/** The status the test server answers a request of `path` with, given `headers`. */
const statusOf = (path: string, headers: Readonly<Record<string, string>>) =>
  Effect.gen(function* () {
    const address = yield* HttpServer.addressFormattedWith((url) => Effect.succeed(url))
    return yield* Effect.callback<number, Error>((resume) => {
      // A fresh socket each time: one a refused upgrade left behind is never reused.
      const asked = request(`${address}${path}`, { headers, agent: false }, (response) => {
        response.resume()
        resume(Effect.succeed(response.statusCode ?? 0))
      })
      // A WebSocket the server lets through answers with an upgrade, not a response.
      asked.on("upgrade", (_, socket) => {
        socket.destroy()
        resume(Effect.succeed(101))
      })
      asked.on("error", (error) => resume(Effect.fail(error)))
      asked.end()
    })
  })

/** The headers of a WebSocket opened by a page of `origin`. */
/** The port of the interface, served apart from the app (Vite's, in `daive dev`). */
const WEB_PORT = 5999

const websocketFrom = (origin: string) => ({
  connection: "Upgrade",
  upgrade: "websocket",
  "sec-websocket-version": "13",
  "sec-websocket-key": "dGhlIHNhbXBsZSBub25jZQ==",
  origin,
})

layer(TestApp({ webPort: WEB_PORT }), { excludeTestServices: true })(
  "platform over WebSocket",
  (it) => {
    describe("PlatformRpcs", () => {
      it.effect("tells how the app runs, for which project, and where its home is", () =>
        Effect.gen(function* () {
          const client = yield* coreClient
          const info = yield* client.ListAppInfo()
          assert.strictEqual(info.mode, "test")
          assert.match(info.version, /^\d+\.\d+\.\d+/)
          assert.strictEqual(info.project.name, "test")
          assert.isTrue(info.home.length > 0)
          // A test's port is chosen once it listens.
          assert.isNull(info.port)
          assert.isAbove(info.startedAt, 0)
          assert.isAtMost(info.startedAt, Date.now())
        }),
      )

      it.effect("beats at once on subscribe, then on its cadence", () =>
        Effect.gen(function* () {
          const client = yield* coreClient
          const [beat] = yield* client.WatchHeartbeat().pipe(Stream.take(1), Stream.runCollect)
          assert.isAbove(beat?.at ?? 0, 0)
        }),
      )
    })

    describe("LocalOnly", () => {
      it.effect("refuses a WebSocket a page of another site opens, and lets the local one in", () =>
        Effect.gen(function* () {
          assert.strictEqual(
            yield* statusOf(CORE_RPC_PATH, websocketFrom("https://evil.example")),
            403,
          )
          assert.strictEqual(yield* statusOf(CORE_RPC_PATH, websocketFrom("null")), 403)
          const own = yield* HttpServer.addressFormattedWith((url) => Effect.succeed(url))
          assert.strictEqual(yield* statusOf(CORE_RPC_PATH, websocketFrom(own)), 101)
          assert.strictEqual(
            yield* statusOf(CORE_RPC_PATH, websocketFrom(`http://localhost:${WEB_PORT}`)),
            101,
          )
        }),
      )

      it.effect("refuses the page of another local server, on any other port", () =>
        Effect.gen(function* () {
          for (const origin of [
            "http://localhost",
            "http://localhost:4000",
            "http://127.0.0.1:8080",
          ]) {
            assert.strictEqual(yield* statusOf(CORE_RPC_PATH, websocketFrom(origin)), 403, origin)
          }
        }),
      )

      it.effect("refuses a request of another site, and one for another host", () =>
        Effect.gen(function* () {
          assert.strictEqual(yield* statusOf("/anything", { origin: "https://evil.example" }), 403)
          assert.strictEqual(yield* statusOf("/anything", { host: "evil.example" }), 403)
        }),
      )
    })
  },
)
