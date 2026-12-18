import { createServer, type Server } from "node:http"
import { connect } from "node:net"
import { networkInterfaces } from "node:os"
import { join } from "node:path"
import { DataSources, PluginSettingsStore } from "@daive/core/composition"
import { type DataSourceStatus, dataSourceId, isTextKey } from "@daive/sdk/contracts"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import { Effect, FileSystem, Schema, Stream } from "effect"
import { HttpServer } from "effect/http"
import {
  FAKE_WRITES_KEY,
  FAKES_FOLDER,
  FORBIDDEN_REMOTE_PORTS,
  REMOTES_FILE,
  remoteAddressOf,
} from "../../src/server/FakeRemotes.ts"
import { SandboxTestApp, sandboxClient } from "../../src/testing/index.ts"
import { INSTANCE, Items } from "../fixtures/remote/plugins/relay/src/server/index.ts"
import { SOURCE } from "../fixtures/remote/plugins/relay/src/shared/plugin.ts"

/** The project of these tests: the plugin `relay`, whose sandbox entry fakes the service it reads. */
const PROJECT = join(import.meta.dirname, "..", "fixtures", "remote")

const PLUGIN = "relay"
const INSTANCE_ID = dataSourceId(PLUGIN, SOURCE, INSTANCE)

/** The sandbox of the project, in this process, on `home` when given. */
const sandbox = (home?: string) =>
  SandboxTestApp({ project: PROJECT, ...(home === undefined ? {} : { home }) })

/** The status of the instance `relay` reads, once `done` says it is the awaited one. */
const statusWhen = (done: (status: DataSourceStatus) => boolean) =>
  Effect.gen(function* () {
    const sources = yield* DataSources
    return yield* sources.statuses.pipe(
      Stream.map((all) => all.find((one) => one.id === INSTANCE_ID)),
      Stream.filter((one): one is DataSourceStatus => one !== undefined && done(one)),
      Stream.runHead,
      Effect.flatMap(Effect.fromOption),
      Effect.timeout("10 seconds"),
      Effect.orDie,
    )
  })

/** The fake remote of `relay`, as the sandbox says it. */
const remoteOfRelay = Effect.gen(function* () {
  const client = yield* sandboxClient
  const remote = (yield* client.ListSandboxInfo()).remotes[PLUGIN]
  assert.isDefined(remote)
  return remote ?? ""
})

const get = (url: string) =>
  Effect.promise(() =>
    fetch(url).then(
      async (response) => ({
        status: response.status,
        retryAfter: response.headers.get("retry-after"),
        body: await response.text(),
      }),
      () => null,
    ),
  )

/** Posts `body` as JSON to `url`: its status, `null` when nothing answered. */
const post = (url: string, body: unknown) =>
  Effect.promise(() =>
    fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }).then(
      (response) => response.status,
      () => null,
    ),
  )

const portOf = (address: string) => Number(new URL(address).port)

/** Whether a connection to `host:port` opens. */
const opens = (host: string, port: number) =>
  Effect.callback<boolean>((resume) => {
    const socket = connect({ host, port })
    socket.setTimeout(1000)
    socket.once("connect", () => {
      socket.destroy()
      resume(Effect.succeed(true))
    })
    socket.once("timeout", () => {
      socket.destroy()
      resume(Effect.succeed(false))
    })
    socket.once("error", () => resume(Effect.succeed(false)))
  })

/**
 * Listens on `port` of the loopback, so that nothing else may, until the scope closes: whatever
 * asks there is answered 503 at once.
 */
const holdPort = (port: number) =>
  Effect.acquireRelease(
    Effect.callback<Server>((resume) => {
      const server = createServer((_request, response) => {
        response.statusCode = 503
        response.end()
      })
      server.once("error", (error) => resume(Effect.die(error)))
      server.listen(port, "127.0.0.1", () => resume(Effect.succeed(server)))
    }),
    (server) =>
      Effect.callback<void>((resume) => {
        server.close(() => resume(Effect.void))
      }),
  )

describe("the sandbox's fake remotes", () => {
  it.live(
    "serve each plugin's fake on the loopback, on a port of its own, which its seed points at",
    () =>
      Effect.gen(function* () {
        const remote = yield* remoteOfRelay
        assert.match(remote, /^http:\/\/127\.0\.0\.1:\d+$/)
        const port = portOf(remote)
        assert.notInclude(FORBIDDEN_REMOTE_PORTS, port)
        const app = yield* HttpServer.addressFormattedWith((address) => Effect.succeed(address))
        assert.notStrictEqual(portOf(app), port)

        assert.deepStrictEqual(yield* get(`${remote}/health`), {
          status: 200,
          retryAfter: null,
          body: "up",
        })
        const items = Schema.decodeUnknownSync(Schema.fromJsonString(Items))(
          (yield* get(`${remote}/items`))?.body,
        )
        assert.deepStrictEqual(items, [{ id: "1", title: "First" }])
        // On the loopback alone: none of the machine's other addresses reaches it.
        for (const one of Object.values(networkInterfaces()).flat()) {
          if (one === undefined || one.internal || one.family !== "IPv4") continue
          assert.isFalse(yield* opens(one.address, port), one.address)
        }

        // The seed saved its address; the plugin reads the fake, never a real service.
        assert.strictEqual((yield* (yield* PluginSettingsStore).values(PLUGIN)).address, remote)
        const read = yield* statusWhen((one) => one.state === "ok" && one.rows === 1)
        assert.isNull(read.message)
      }).pipe(Effect.provide(sandbox()), Effect.scoped, Effect.provide(NodeServices.layer)),
    30_000,
  )

  it.live(
    "slow a fake down, answer an error or nothing while a fault holds, and its source follows",
    () =>
      Effect.gen(function* () {
        const client = yield* sandboxClient
        const remote = yield* remoteOfRelay
        const sources = yield* DataSources
        yield* statusWhen((one) => one.state === "ok" && one.rows === 1)

        // A remote the sandbox does not serve has no fault to hold.
        const refused = yield* client
          .SetFault({ fault: { _tag: "Remote", plugin: "nobody", latencyMs: 0, error: null } })
          .pipe(Effect.flip)
        assert.isTrue(
          refused._tag === "Refused" &&
            isTextKey(refused.message) &&
            refused.message.key === "core.sandbox.noRemote",
        )

        yield* client.SetFault({
          fault: {
            _tag: "Remote",
            plugin: PLUGIN,
            latencyMs: 0,
            error: { _tag: "Status", status: 401, retryAfterSeconds: null },
          },
        })
        assert.strictEqual((yield* get(`${remote}/health`))?.status, 401)
        yield* sources.refreshOf(PLUGIN)
        const failing = yield* statusWhen((one) => one.state === "failing")
        assert.isNotNull(failing.message)
        // What it held stays while it fails.
        assert.strictEqual(failing.rows, 1)

        yield* client.SetFault({
          fault: {
            _tag: "Remote",
            plugin: PLUGIN,
            latencyMs: 300,
            error: { _tag: "Status", status: 429, retryAfterSeconds: 7 },
          },
        })
        const started = Date.now()
        const limited = yield* get(`${remote}/health`)
        assert.isAtLeast(Date.now() - started, 250)
        assert.deepStrictEqual([limited?.status, limited?.retryAfter], [429, "7"])

        yield* client.SetFault({
          fault: { _tag: "Remote", plugin: PLUGIN, latencyMs: 0, error: { _tag: "Unreachable" } },
        })
        assert.isNull(yield* get(`${remote}/health`))
        assert.deepStrictEqual(
          (yield* client.ListFaults()).map((one) => one._tag),
          ["Remote"],
        )

        yield* client.ClearFault({ fault: { _tag: "Remote", plugin: PLUGIN } })
        assert.strictEqual((yield* get(`${remote}/health`))?.status, 200)
        yield* sources.refreshOf(PLUGIN)
        yield* statusWhen((one) => one.state === "ok" && one.rows === 1)

        // The service asked for an hour: the source is not read again before, and what it held stays.
        yield* client.SetFault({
          fault: {
            _tag: "Remote",
            plugin: PLUGIN,
            latencyMs: 0,
            error: { _tag: "Status", status: 429, retryAfterSeconds: 3600 },
          },
        })
        yield* sources.refreshOf(PLUGIN)
        const waiting = yield* statusWhen(
          (one) =>
            one.state === "limited" && one.nextAt !== null && one.nextAt - Date.now() > 50 * 60_000,
        )
        assert.strictEqual(waiting.rows, 1)
        // Clearing the fault does not open the door, as with a real service: it still asks to wait.
        yield* client.ClearFault({ fault: { _tag: "Remote", plugin: PLUGIN } })
        yield* sources.refreshOf(PLUGIN)
        yield* sources.refreshOf(PLUGIN)
        const held = yield* statusWhen((one) => one.state === "limited" && one.nextAt !== null)
        assert.isAbove((held.nextAt ?? 0) - Date.now(), 50 * 60_000 - 5_000)
      }).pipe(Effect.provide(sandbox()), Effect.scoped, Effect.provide(NodeServices.layer)),
    30_000,
  )

  it.live(
    "keep a fake's world and port across a restart, and move the settings when the port is taken",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const home = yield* fs.makeTempDirectoryScoped({ prefix: "daive-sandbox-test-" })

        const first = yield* Effect.gen(function* () {
          const client = yield* sandboxClient
          yield* statusWhen((one) => one.state === "ok" && one.rows === 1)
          // The cue changes the fake's world and has the plugin read it at once.
          yield* client.Happen({ cue: "item-added", args: { title: "Second" } })
          const read = yield* statusWhen((one) => one.rows === 2)
          assert.strictEqual(read.state, "ok")
          return yield* remoteOfRelay
        }).pipe(Effect.provide(sandbox(home)), Effect.scoped)
        assert.isTrue(yield* fs.exists(join(home, "fakes", PLUGIN, "world.json")))
        assert.isTrue(yield* fs.exists(join(home, REMOTES_FILE)))

        // Started again on its home: the same port, the same world.
        yield* Effect.gen(function* () {
          assert.strictEqual(yield* remoteOfRelay, first)
          const items = Schema.decodeUnknownSync(Schema.fromJsonString(Items))(
            (yield* get(`${first}/items`))?.body,
          )
          assert.deepStrictEqual(
            items.map(({ title }) => title),
            ["First", "Second"],
          )
        }).pipe(Effect.provide(sandbox(home)), Effect.scoped)

        // Its port taken meanwhile: another one, and the settings follow it.
        yield* Effect.gen(function* () {
          yield* holdPort(portOf(first))
          yield* Effect.gen(function* () {
            const moved = yield* remoteOfRelay
            assert.notStrictEqual(moved, first)
            assert.strictEqual(moved, remoteAddressOf(portOf(moved)))
            assert.strictEqual((yield* (yield* PluginSettingsStore).values(PLUGIN)).address, moved)
            yield* (yield* DataSources).refreshOf(PLUGIN)
            yield* statusWhen((one) => one.state === "ok" && one.rows === 2)
          }).pipe(Effect.provide(sandbox(home)), Effect.scoped)
        }).pipe(Effect.scoped)
      }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
    60_000,
  )

  it.live(
    "record each write a fake took, list them the latest first, and keep them across a restart",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const home = yield* fs.makeTempDirectoryScoped({ prefix: "daive-sandbox-test-" })
        const file = join(home, FAKES_FOLDER, PLUGIN, `${FAKE_WRITES_KEY}.json`)

        yield* Effect.gen(function* () {
          const client = yield* sandboxClient
          const remote = yield* remoteOfRelay
          // None yet, and listing creates nothing.
          assert.deepStrictEqual(yield* client.ListFakeWrites({}), [])
          assert.isFalse(yield* fs.exists(file))

          assert.strictEqual(yield* post(`${remote}/items`, { title: "Second" }), 201)
          assert.strictEqual(yield* post(`${remote}/items`, { title: "Third" }), 201)
          // A write the fake refuses changes nothing and is not recorded.
          assert.strictEqual(yield* post(`${remote}/items`, { name: "No title" }), 400)

          const writes = yield* client.ListFakeWrites({})
          assert.deepStrictEqual(
            writes.map(({ plugin, kind, entity, body }) => ({ plugin, kind, entity, body })),
            [
              {
                plugin: PLUGIN,
                kind: "item.create",
                entity: { kind: "relay.item", id: "3" },
                body: { title: "Third" },
              },
              {
                plugin: PLUGIN,
                kind: "item.create",
                entity: { kind: "relay.item", id: "2" },
                body: { title: "Second" },
              },
            ],
          )
          assert.isAtLeast(writes[0]?.at ?? 0, writes[1]?.at ?? 0)
          assert.deepStrictEqual(yield* client.ListFakeWrites({ plugin: PLUGIN }), writes)
          assert.deepStrictEqual(yield* client.ListFakeWrites({ plugin: "nobody" }), [])

          // The key they are kept under is the sandbox's own: a plugin's fake may not take it.
          const refused = yield* client.Happen({ cue: "writes-taken" }).pipe(Effect.flip)
          assert.isTrue(
            refused._tag === "Refused" &&
              isTextKey(refused.message) &&
              refused.message.key === "core.sandbox.cueFailed",
          )
          assert.strictEqual((yield* client.ListFakeWrites({})).length, 2)
        }).pipe(Effect.provide(sandbox(home)), Effect.scoped)
        assert.isTrue(yield* fs.exists(file))

        // Started again on its home: the writes are still there.
        yield* Effect.gen(function* () {
          const client = yield* sandboxClient
          assert.deepStrictEqual(
            (yield* client.ListFakeWrites({})).map(({ body }) => body),
            [{ title: "Third" }, { title: "Second" }],
          )
        }).pipe(Effect.provide(sandbox(home)), Effect.scoped)
      }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
    60_000,
  )
})
