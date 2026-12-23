import { mkdtempSync, rmSync } from "node:fs"
import { createServer, type Server } from "node:http"
import type { AddressInfo } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { looksLikeSecretWrite, secretWriteOf, type VaultState } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import { Effect, Layer, Redacted, Stream } from "effect"
import { FetchHttpClient, HttpClient, HttpClientRequest } from "effect/http"
import {
  type BrokeredRequest,
  declaredCallOf,
  KeeperCore,
  serveKeeper,
  storageIn,
} from "../../../src/keeper/index.ts"
import { brokered } from "../../../src/server/secrets/application/brokered.ts"
import { Keeper, KeeperProcess } from "../../../src/server/secrets/index.ts"

const PHRASE = "correct horse battery"
const VALUE = "acme-0123456789"

/** A real vault behind its real door, and a service that says back what it was sent. */
const given = Effect.gen(function* () {
  const home = yield* Effect.acquireRelease(
    Effect.sync(() => mkdtempSync(join(tmpdir(), "daive-door-"))),
    (folder) => Effect.sync(() => rmSync(folder, { recursive: true, force: true })),
  )
  const core = new KeeperCore({
    storage: storageIn(home),
    code: { digests: () => ({}), load: async () => new Map() },
    page: () => null,
    cost: { N: 2 ** 10, r: 8, p: 1 },
  })
  yield* Effect.promise(() => core.start())
  const served = yield* Effect.acquireRelease(
    Effect.promise(() => serveKeeper({ core, port: 0, key: "the-key" })),
    (server) => Effect.promise(() => server.close()),
  )
  const service = createServer((request, response) => {
    const chunks: Array<Buffer> = []
    request.on("data", (chunk: Buffer) => chunks.push(chunk))
    request.on("end", () => {
      response.writeHead(201, { "x-heard": String(request.headers.authorization) })
      response.end(Buffer.concat(chunks))
    })
  })
  yield* Effect.acquireRelease(
    Effect.promise(() => new Promise<void>((done) => service.listen(0, "127.0.0.1", done))),
    () => Effect.promise(() => new Promise((done) => service.close(done))),
  )
  return {
    core,
    port: served.port,
    url: `http://127.0.0.1:${(service.address() as AddressInfo).port}`,
  }
})

const requestTo = (url: string): BrokeredRequest => ({
  caller: { kind: "plugin", id: "tracker" },
  method: "POST",
  url,
  headers: { authorization: "Bearer {{token}}" },
})

const until = (keeper: Keeper["Service"], when: (state: VaultState) => boolean) =>
  keeper.changes.pipe(
    Stream.filter(when),
    Stream.runHead,
    Effect.timeout("10 seconds"),
    Effect.asVoid,
  )

const at = (port: number, key: string) => KeeperProcess.layer({ port, key: Redacted.make(key) })

describe("the server and the keeper of its run", () => {
  it.live("follow each other, and a request leaves with bytes both ways", () =>
    Effect.gen(function* () {
      const { core, port, url } = yield* given
      yield* Effect.gen(function* () {
        const keeper = yield* Keeper
        yield* until(keeper, (state) => state.lock === "new")
        const closed = yield* Effect.flip(keeper.send(requestTo(url), null))
        assert.strictEqual(closed.code, "locked")

        yield* Effect.promise(() => core.create(PHRASE))
        yield* Effect.promise(() =>
          core.setSecret(PHRASE, {
            owner: "tracker",
            name: "token",
            value: VALUE,
            from: null,
            destinations: [],
            claude: false,
            ask: false,
          }),
        )
        const refused = yield* Effect.flip(keeper.send(requestTo(url), null))
        assert.deepStrictEqual([refused.code, refused.origin], ["destination", url])
        yield* until(keeper, (state) => state.pending.length === 1)
        yield* Effect.promise(() =>
          core.acceptDestination(PHRASE, { owner: "tracker", name: "token", origin: url }),
        )
        assert.strictEqual(yield* keeper.judge(requestTo(url)), "free")

        const body = new Uint8Array([0, 255, 10, 13, 128])
        const answer = yield* keeper.send(requestTo(url), body)
        assert.strictEqual(answer.status, 201)
        assert.deepStrictEqual([...answer.body], [...body])
        assert.include(answer.headers["x-heard"], "Bearer")
        assert.notInclude(answer.headers["x-heard"], VALUE)
        assert.notInclude(JSON.stringify(yield* keeper.state), VALUE)

        yield* keeper.lock
        yield* until(keeper, (state) => state.lock === "locked")
      }).pipe(Effect.provide(at(port, "the-key")))
    }).pipe(Effect.scoped),
  )

  it.live("make the read of a plugin as its write: the name of its secret crosses", () =>
    Effect.gen(function* () {
      const { core, port, url } = yield* given
      yield* Effect.promise(() => core.create(PHRASE))
      yield* Effect.promise(() =>
        core.setSecret(PHRASE, {
          owner: "tracker",
          name: "token",
          value: VALUE,
          from: null,
          destinations: [url],
          claude: false,
          ask: false,
        }),
      )
      yield* Effect.gen(function* () {
        const client = brokered(yield* HttpClient.HttpClient, yield* Keeper, "tracker")
        const read = HttpClientRequest.get(`${url}/issues`, { acceptJson: true }).pipe(
          HttpClientRequest.bearerToken("{{token}}"),
        )
        const write = HttpClientRequest.post(`${url}/issues`).pipe(
          HttpClientRequest.bearerToken("{{token}}"),
          HttpClientRequest.bodyJsonUnsafe({ title: "x" }),
        )
        for (const request of [read, write]) {
          const answer = yield* client.execute(request)
          assert.strictEqual(answer.status, 201)
          assert.match(answer.headers["x-heard"] ?? "", /^Bearer /)
          assert.notInclude(answer.headers["x-heard"], "redacted")
        }
      }).pipe(Effect.provide(Layer.merge(at(port, "the-key"), FetchHttpClient.layer)))
    }).pipe(Effect.scoped),
  )

  it.live("say that a request may have left when the keeper goes while it sends it", () =>
    Effect.gen(function* () {
      const listening = (server: Server) =>
        Effect.acquireRelease(
          Effect.promise(
            () =>
              new Promise<number>((done) =>
                server.listen(0, "127.0.0.1", () => done((server.address() as AddressInfo).port)),
              ),
          ),
          () => Effect.promise(() => new Promise((done) => server.close(done))),
        )
      const sent = (port: number) =>
        Effect.gen(function* () {
          const { code, left } = yield* Effect.flip(
            (yield* Keeper).send(requestTo("https://x.dev"), null),
          )
          return [code, left]
        }).pipe(Effect.provide(at(port, "the-key")))

      const dying = yield* listening(createServer((request) => request.socket.destroy()))
      assert.deepStrictEqual(yield* sent(dying), ["network", true])
      const halfway = yield* listening(
        createServer((request, response) => {
          response.writeHead(409, { "content-length": "100" })
          response.write("{", () => request.socket.destroy())
        }),
      )
      assert.deepStrictEqual(yield* sent(halfway), ["network", true])
      // Nobody listens there any more: nothing left.
      const gone = yield* Effect.scoped(listening(createServer()))
      assert.deepStrictEqual(yield* sent(gone), ["locked", undefined])
    }).pipe(Effect.scoped),
  )

  it.live("says nothing to a server that does not hold the key of the run", () =>
    Effect.gen(function* () {
      const { port, url } = yield* given
      yield* Effect.gen(function* () {
        const keeper = yield* Keeper
        assert.isTrue(yield* Effect.isFailure(keeper.judge(requestTo(url))))
        yield* Effect.sleep("100 millis")
        assert.strictEqual((yield* keeper.state).lock, "absent")
      }).pipe(Effect.provide(at(port, "another")))
    }).pipe(Effect.scoped),
  )
})

describe("a write declared by its address", () => {
  it("is read the same way by the editor and by the keeper", () => {
    for (const text of [
      "POST https://api.acme.com/deploys",
      "  DELETE   https://api.acme.com/deploys/*/lock ",
      "PUT http://127.0.0.1:8080/x",
      "GET https://api.acme.com/deploys",
      "post https://api.acme.com/deploys",
      "POST https://api.acme.com/deploys?x=1",
      "POST https://api.acme.com/deploys#x",
      "POST https://me:pass@api.acme.com/deploys",
      "POST /deploys",
      "POST ftp://acme.com/x",
      "POST https://api.acme.com/deploys twice",
      "gitlab.add_labels",
      "",
    ]) {
      const [read, kept] = [secretWriteOf(text), declaredCallOf(text)]
      assert.strictEqual(read === null, kept === null, text)
      if (read !== null && kept !== null) {
        assert.isTrue(looksLikeSecretWrite(text))
        assert.strictEqual(read.method, kept.method)
        assert.strictEqual(new URL(read.address).href, kept.url.href)
      }
    }
  })
})
