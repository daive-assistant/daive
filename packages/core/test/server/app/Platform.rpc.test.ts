import { readdirSync, readFileSync, statSync } from "node:fs"
import { request } from "node:http"
import { join } from "node:path"
import {
  ACCESS_CHECK_PATH,
  ACCESS_PROTOCOL,
  ACCESS_TOKEN_PROTOCOL_PREFIX,
  CORE_RPC_PATH,
  pluginRpcPath,
} from "@daive/sdk/contracts"
import { assert, describe, layer } from "@effect/vitest"
import { Effect, Layer, Logger, Redacted, References, Stream } from "effect"
import { HttpServer } from "effect/http"
import { AccessToken, Home } from "../../../src/server/platform/index.ts"
import { accessHeaders, coreClient, TestApp } from "../../../src/testing/index.ts"

/** Every line the app logs, its message and its annotations, as text. */
const logged: Array<string> = []
const Collected = Logger.layer([
  Logger.make(({ message, fiber }) => {
    const annotations = fiber.getRef(References.CurrentLogAnnotations)
    logged.push(JSON.stringify({ message, annotations }))
  }),
])

/** The status the test server answers a request of `path` with, given `headers`. */
const statusOf = (
  path: string,
  headers: Readonly<Record<string, string>>,
  method: "GET" | "POST" = "GET",
) =>
  Effect.gen(function* () {
    const address = yield* HttpServer.addressFormattedWith((url) => Effect.succeed(url))
    return yield* Effect.callback<number, Error>((resume) => {
      // A fresh socket each time: one a refused upgrade left behind is never reused.
      const asked = request(`${address}${path}`, { headers, method, agent: false }, (response) => {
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

/** The port of the interface, served apart from the app (Vite's, in `daive dev`). */
const WEB_PORT = 5999

/** The headers of a WebSocket opened by a page of `origin`, with `more` (the token) if given. */
const websocketFrom = (origin: string, more: Readonly<Record<string, string>> = {}) => ({
  connection: "Upgrade",
  upgrade: "websocket",
  "sec-websocket-version": "13",
  "sec-websocket-key": "dGhlIHNhbXBsZSBub25jZQ==",
  origin,
  ...more,
})

/** The subprotocols a page offers with `token`, as the web interface does. */
const offering = (token: string) => ({
  "sec-websocket-protocol": `${ACCESS_PROTOCOL}, ${ACCESS_TOKEN_PROTOCOL_PREFIX}${token}`,
})

const ownOrigin = HttpServer.addressFormattedWith((url) => Effect.succeed(url))

/** The token of the app under test, as its harness holds it. */
const tokenOfApp = Effect.gen(function* () {
  const access = yield* AccessToken
  return Redacted.value(access.value)
})

/** Every file under `folder`, read as text. */
const filesUnder = (folder: string): Array<{ readonly file: string; readonly text: string }> =>
  readdirSync(folder, { recursive: true, encoding: "utf8" })
    .map((name) => join(folder, name))
    .filter((file) => statSync(file).isFile())
    .map((file) => ({ file, text: readFileSync(file, "latin1") }))

layer(TestApp({ webPort: WEB_PORT }).pipe(Layer.provide(Collected)), {
  excludeTestServices: true,
})("platform over WebSocket", (it) => {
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
        const access = yield* accessHeaders
        assert.strictEqual(
          yield* statusOf(CORE_RPC_PATH, websocketFrom("https://evil.example", access)),
          403,
        )
        assert.strictEqual(yield* statusOf(CORE_RPC_PATH, websocketFrom("null", access)), 403)
        const own = yield* ownOrigin
        assert.strictEqual(yield* statusOf(CORE_RPC_PATH, websocketFrom(own, access)), 101)
        assert.strictEqual(
          yield* statusOf(CORE_RPC_PATH, websocketFrom(`http://localhost:${WEB_PORT}`, access)),
          101,
        )
      }),
    )

    it.effect("refuses the page of another local server, on any other port", () =>
      Effect.gen(function* () {
        const access = yield* accessHeaders
        for (const origin of [
          "http://localhost",
          "http://localhost:4000",
          "http://127.0.0.1:8080",
        ]) {
          assert.strictEqual(
            yield* statusOf(CORE_RPC_PATH, websocketFrom(origin, access)),
            403,
            origin,
          )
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

  describe("the access token", () => {
    it.effect("refuses the local page's WebSocket without the token, or with another", () =>
      Effect.gen(function* () {
        const own = yield* ownOrigin
        for (const path of [CORE_RPC_PATH, pluginRpcPath("anything")]) {
          // What a local process that forges the headers of the page sends: refused.
          assert.strictEqual(yield* statusOf(path, websocketFrom(own)), 401, path)
          assert.strictEqual(
            yield* statusOf(path, websocketFrom(own, offering("not-this-runs-token"))),
            401,
            path,
          )
          assert.strictEqual(
            yield* statusOf(path, websocketFrom(own, { authorization: "Bearer not-this-one" })),
            401,
            path,
          )
          assert.strictEqual(
            yield* statusOf(path, websocketFrom(own, { authorization: "Basic dXNlcjpwYXNz" })),
            401,
            path,
          )
        }
        // A prefix of the token, or the token with more, is another token.
        const token = yield* tokenOfApp
        assert.strictEqual(
          yield* statusOf(CORE_RPC_PATH, websocketFrom(own, offering(token.slice(0, -1)))),
          401,
        )
        assert.strictEqual(
          yield* statusOf(CORE_RPC_PATH, websocketFrom(own, offering(`${token}x`))),
          401,
        )
      }),
    )

    it.effect("lets the page in with the token, as a subprotocol or a bearer header", () =>
      Effect.gen(function* () {
        const own = yield* ownOrigin
        const token = yield* tokenOfApp
        assert.strictEqual(yield* statusOf(CORE_RPC_PATH, websocketFrom(own, offering(token))), 101)
        assert.strictEqual(
          yield* statusOf(CORE_RPC_PATH, websocketFrom(own, yield* accessHeaders)),
          101,
        )
        // Past the token, the routes answer as they would: a plugin there is none of is not found.
        assert.strictEqual(
          yield* statusOf(pluginRpcPath("nope"), { origin: own, ...(yield* accessHeaders) }),
          404,
        )
      }),
    )

    it.effect("answers the page's check: 204 with the token, 401 without", () =>
      Effect.gen(function* () {
        const own = yield* ownOrigin
        assert.strictEqual(yield* statusOf(ACCESS_CHECK_PATH, {}), 401)
        assert.strictEqual(yield* statusOf(ACCESS_CHECK_PATH, { authorization: "Bearer x" }), 401)
        assert.strictEqual(yield* statusOf(ACCESS_CHECK_PATH, yield* accessHeaders), 204)
        // `//rpc/access` is still under `/rpc`, and so is `/%72pc/access`, which the router decodes.
        assert.strictEqual(yield* statusOf(`/${ACCESS_CHECK_PATH}`, { origin: own }), 401)
        const encoded = ACCESS_CHECK_PATH.replace("/rpc", "/%72pc")
        assert.strictEqual(yield* statusOf(encoded, {}), 401)
        assert.strictEqual(yield* statusOf(encoded, yield* accessHeaders), 204)
      }),
    )

    it.effect("asks for it on anything that is not a plain read, never on the page's files", () =>
      Effect.gen(function* () {
        const own = yield* ownOrigin
        assert.strictEqual(yield* statusOf("/anything", { origin: own }, "POST"), 401)
        assert.strictEqual(
          yield* statusOf("/anything", { origin: own, ...(yield* accessHeaders) }, "POST"),
          404,
        )
        // The interface's files are read by a page that has no token yet: not refused for it.
        assert.strictEqual(yield* statusOf("/index.html", {}), 404)
        assert.strictEqual(yield* statusOf("/assets/app.js", { "sec-fetch-site": "none" }), 404)
      }),
    )

    it.effect("never says the token: not in a log line, nor in a file of the home", () =>
      Effect.gen(function* () {
        const own = yield* ownOrigin
        const token = yield* tokenOfApp
        // Refused requests are logged: with a wrong token, and with the right one as a prefix.
        yield* statusOf(CORE_RPC_PATH, websocketFrom(own, offering(`${token}-wrong`)))
        yield* statusOf(CORE_RPC_PATH, websocketFrom(own, { authorization: `Bearer ${token}x` }))
        yield* statusOf(CORE_RPC_PATH, websocketFrom(own, offering(token)))
        const client = yield* coreClient
        yield* client.ListAppInfo()
        assert.isTrue(
          logged.some((line) => line.includes("Refused a request without this run's access token")),
        )
        assert.deepStrictEqual(
          logged.filter((line) => line.includes(token)),
          [],
        )
        // What the app keeps (events, notifications, runs, settings): none of it holds the token.
        const home = yield* Home
        assert.deepStrictEqual(
          filesUnder(home.directory)
            .filter(({ text }) => text.includes(token))
            .map(({ file }) => file),
          [],
        )
        // The service's own value prints as redacted.
        const access = yield* AccessToken
        assert.notInclude(String(access.value), token)
        assert.notInclude(JSON.stringify(access.value), token)
      }),
    )
  })
})
