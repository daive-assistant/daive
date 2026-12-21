import { mkdtempSync, rmSync } from "node:fs"
import {
  createServer,
  type IncomingHttpHeaders,
  type IncomingMessage,
  type OutgoingHttpHeaders,
  request,
  type Server,
} from "node:http"
import { connect, type Socket } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { OpenLoopbackGate } from "@daive/sdk/server"
import { assert, describe, it } from "@effect/vitest"
import { Deferred, Effect, Exit, Fiber, Scope, Stream } from "effect"
import { LoopbackGates } from "../../../src/server/platform/index.ts"

const TEN_MB = 10 * 1024 * 1024
const CHUNK = Buffer.alloc(64 * 1024, 7)

/** What the service behind the door saw of the last request it was sent. */
interface Seen {
  path: string
  headers: IncomingHttpHeaders
}

/**
 * The service behind the door, on a Unix socket of a temporary folder (short: a socket's path has
 * about a hundred characters at most): `/big` streams 10 MB with policies of its own, `/slow` sends
 * a first chunk and the rest once `release` is called, `/echo` tells what it read, and an upgrade
 * echoes every byte it gets.
 */
const upstream = Effect.acquireRelease(
  Effect.callback<{
    readonly socket: string
    readonly seen: Seen
    readonly release: () => void
    readonly server: Server
  }>((resume) => {
    const folder = mkdtempSync(join(tmpdir(), "gate-"))
    const socket = join(folder, "u.sock")
    const seen: Seen = { path: "", headers: {} }
    let release = () => {}
    const server = createServer((incoming, answer) => {
      seen.path = incoming.url ?? ""
      seen.headers = incoming.headers
      if (incoming.url === "/big") {
        answer.writeHead(200, {
          "content-type": "application/octet-stream",
          "content-security-policy": "default-src 'self'",
          "referrer-policy": "unsafe-url",
        })
        let sent = 0
        const more = () => {
          while (sent < TEN_MB) {
            sent += CHUNK.length
            if (!answer.write(CHUNK)) return void answer.once("drain", more)
          }
          answer.end()
        }
        more()
      } else if (incoming.url === "/slow") {
        answer.writeHead(200, { "content-type": "text/plain" })
        answer.write("first ")
        release = () => answer.end("last")
      } else {
        let size = 0
        incoming.on("data", (chunk: Buffer) => {
          size += chunk.length
        })
        incoming.on("end", () => {
          answer.writeHead(200, { "content-type": "application/json" })
          answer.end(JSON.stringify({ size }))
        })
      }
    })
    server.on("upgrade", (incoming: IncomingMessage, raw: Socket) => {
      seen.path = incoming.url ?? ""
      seen.headers = incoming.headers
      raw.write(
        "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n",
      )
      raw.pipe(raw)
    })
    server.listen(socket, () =>
      resume(
        Effect.succeed({
          socket,
          seen,
          release: () => release(),
          server,
        }),
      ),
    )
    // Removed with the service.
    server.once("close", () => rmSync(folder, { recursive: true, force: true }))
  }),
  ({ server }) =>
    Effect.callback<void>((resume) => {
      server.close(() => resume(Effect.void))
      server.closeAllConnections()
    }),
)

/** A door to `socket`, open until the scope closes. */
const openTo = (socket: string, port?: number) =>
  Effect.gen(function* () {
    const gates = yield* LoopbackGates
    return yield* gates.open({ upstream: socket, port, cookies: ["vscode-*", "code-server*"] })
  }).pipe(Effect.provide(LoopbackGates.layer))

interface Answer {
  readonly status: number
  readonly headers: IncomingHttpHeaders
  readonly body: Buffer
}

/** A request to the door, read whole. */
const send = (
  gate: OpenLoopbackGate,
  path: string,
  options: {
    readonly method?: string
    readonly headers?: OutgoingHttpHeaders
    readonly body?: Buffer
  } = {},
) =>
  Effect.callback<Answer, Error>((resume) => {
    const out = request(
      {
        host: "127.0.0.1",
        port: gate.port,
        path,
        method: options.method ?? "GET",
        headers: options.headers,
        agent: false,
      },
      (answer) => {
        const chunks: Array<Buffer> = []
        answer.on("data", (chunk: Buffer) => chunks.push(chunk))
        answer.on("end", () =>
          resume(
            Effect.succeed({
              status: answer.statusCode ?? 0,
              headers: answer.headers,
              body: Buffer.concat(chunks),
            }),
          ),
        )
      },
    )
    out.on("error", (error) => resume(Effect.fail(error)))
    out.end(options.body)
  })

/** A raw connection to the door that asks for a WebSocket, and what it read until the head ended. */
const upgrade = (gate: OpenLoopbackGate, headers: Readonly<Record<string, string>>) =>
  Effect.callback<{ readonly socket: Socket; readonly head: string }, Error>((resume) => {
    const socket = connect(gate.port, "127.0.0.1")
    let read = ""
    const onData = (chunk: Buffer) => {
      read += chunk.toString("latin1")
      if (read.includes("\r\n\r\n")) {
        socket.off("data", onData)
        resume(Effect.succeed({ socket, head: read }))
      }
    }
    socket.on("data", onData)
    socket.once("error", (error) => resume(Effect.fail(error)))
    const lines = [
      `GET /${gate.secret}/socket?x=1 HTTP/1.1`,
      `Host: 127.0.0.1:${gate.port}`,
      "Connection: Upgrade",
      "Upgrade: websocket",
      "Sec-WebSocket-Version: 13",
      "Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==",
      ...Object.entries(headers).map(([name, value]) => `${name}: ${value}`),
    ]
    socket.write(`${lines.join("\r\n")}\r\n\r\n`)
  })

/** Writes `text` on `socket` and waits for it to come back. */
const echo = (socket: Socket, text: string) =>
  Effect.callback<string>((resume) => {
    let read = ""
    const onData = (chunk: Buffer) => {
      read += chunk.toString("utf8")
      if (read.length >= text.length) {
        socket.off("data", onData)
        resume(Effect.succeed(read))
      }
    }
    socket.on("data", onData)
    socket.write(text)
  })

/** Waits for `socket` to be closed. */
const closed = (socket: Socket) =>
  Effect.callback<void>((resume) => {
    if (socket.destroyed) return resume(Effect.void)
    socket.once("close", () => resume(Effect.void))
  })

/** Waits until `connections` says `count`. */
const counting = (gate: OpenLoopbackGate, count: number) =>
  gate.connections.pipe(
    Stream.filter((now) => now === count),
    Stream.take(1),
    Stream.runDrain,
    Effect.timeout("5 seconds"),
  )

describe("LoopbackGates", () => {
  it.live("listens on 127.0.0.1 at a secret path of 32 random bytes", () =>
    Effect.gen(function* () {
      const service = yield* upstream
      const gate = yield* openTo(service.socket)
      const other = yield* openTo(service.socket)
      assert.match(gate.secret, /^[A-Za-z0-9_-]{43}$/)
      assert.notStrictEqual(gate.secret, other.secret)
      assert.notStrictEqual(gate.port, other.port)
      assert.strictEqual(gate.url, `http://127.0.0.1:${gate.port}/${gate.secret}/`)
    }).pipe(Effect.scoped),
  )

  it.live("streams 10 MB through, unbuffered, with its own policies on the answer", () =>
    Effect.gen(function* () {
      const service = yield* upstream
      const gate = yield* openTo(service.socket)
      const big = yield* send(gate, `/${gate.secret}/big`)
      assert.strictEqual(big.status, 200)
      assert.strictEqual(big.body.length, TEN_MB)
      assert.strictEqual(big.headers["referrer-policy"], "no-referrer")
      assert.strictEqual(
        big.headers["content-security-policy"],
        "default-src 'self', frame-ancestors http://127.0.0.1:* http://localhost:*",
      )
      assert.strictEqual(service.seen.path, "/big")
      assert.strictEqual(service.seen.headers.host, `127.0.0.1:${gate.port}`)

      // The first chunk arrives while the service still holds the rest: nothing waits for the end.
      const first = yield* Deferred.make<void>()
      const slow = yield* Effect.callback<string, Error>((resume) => {
        const out = request(
          { host: "127.0.0.1", port: gate.port, path: `/${gate.secret}/slow`, agent: false },
          (answer) => {
            let text = ""
            answer.on("data", (chunk: Buffer) => {
              text += chunk.toString("utf8")
              if (text === "first ") Deferred.doneUnsafe(first, Effect.void)
            })
            answer.on("end", () => resume(Effect.succeed(text)))
          },
        )
        out.on("error", (error) => resume(Effect.fail(error)))
        out.end()
      }).pipe(Effect.forkScoped)
      yield* Deferred.await(first).pipe(Effect.timeout("5 seconds"))
      service.release()
      assert.strictEqual(yield* Fiber.join(slow), "first last")
    }).pipe(Effect.scoped),
  )

  it.live("sends a write of its own origin on, with the cookies it admits alone", () =>
    Effect.gen(function* () {
      const service = yield* upstream
      const gate = yield* openTo(service.socket)
      const body = Buffer.alloc(3 * 1024 * 1024, 1)
      const answer = yield* send(gate, `/${gate.secret}/echo?x=1`, {
        method: "POST",
        body,
        headers: {
          origin: `http://127.0.0.1:${gate.port}`,
          cookie: "vscode-tkn=a; daive-access=b; code-server-session=c",
        },
      })
      assert.strictEqual(answer.status, 200)
      assert.deepStrictEqual(JSON.parse(answer.body.toString("utf8")), { size: body.length })
      assert.strictEqual(service.seen.path, "/echo?x=1")
      assert.strictEqual(service.seen.headers.cookie, "vscode-tkn=a; code-server-session=c")
      assert.strictEqual(service.seen.headers.host, `127.0.0.1:${gate.port}`)
    }).pipe(Effect.scoped),
  )

  it.live("answers what it refuses at the door, with no body", () =>
    Effect.gen(function* () {
      const service = yield* upstream
      const gate = yield* openTo(service.socket)
      const missing = yield* send(gate, "/big")
      assert.strictEqual(missing.status, 404)
      assert.strictEqual(missing.body.length, 0)
      assert.strictEqual(missing.headers["referrer-policy"], "no-referrer")
      const rebound = yield* send(gate, `/${gate.secret}/big`, {
        headers: { host: `evil.test:${gate.port}` },
      })
      assert.strictEqual(rebound.status, 403)
      const forged = yield* send(gate, `/${gate.secret}/echo`, {
        method: "POST",
        headers: { origin: "http://127.0.0.1:5173" },
      })
      assert.strictEqual(forged.status, 403)
      const { socket, head } = yield* upgrade(gate, {})
      assert.match(head, /^HTTP\/1\.1 403 /)
      yield* closed(socket)
      // Nothing of it reached the service.
      assert.strictEqual(service.seen.path, "")
    }).pipe(Effect.scoped),
  )

  it.live("keeps a WebSocket alive, counted as one connection until it closes", () =>
    Effect.gen(function* () {
      const service = yield* upstream
      const gate = yield* openTo(service.socket)
      const seen: Array<number> = []
      yield* gate.connections.pipe(
        Stream.runForEach((now) => Effect.sync(() => seen.push(now))),
        Effect.forkScoped,
      )
      yield* counting(gate, 0)
      const { socket, head } = yield* upgrade(gate, { Origin: `http://127.0.0.1:${gate.port}` })
      assert.match(head, /^HTTP\/1\.1 101 /)
      assert.strictEqual(service.seen.path, "/socket?x=1")
      yield* counting(gate, 1)
      assert.strictEqual(yield* echo(socket, "hello"), "hello")
      yield* Effect.sleep("300 millis")
      assert.strictEqual(yield* echo(socket, "still here"), "still here")
      socket.end()
      yield* counting(gate, 0)
      assert.deepStrictEqual(seen, [0, 1, 0])
    }).pipe(Effect.scoped),
  )

  it.live("takes the port it had when it is free, another when it is taken", () =>
    Effect.gen(function* () {
      const service = yield* upstream
      const scope = yield* Scope.make()
      const first = yield* openTo(service.socket).pipe(Scope.provide(scope))
      const taken = yield* openTo(service.socket, first.port)
      assert.notStrictEqual(taken.port, first.port)
      yield* Scope.close(scope, Exit.void)
      const again = yield* openTo(service.socket, first.port)
      assert.strictEqual(again.port, first.port)
      assert.strictEqual((yield* send(again, `/${again.secret}/echo`)).status, 200)
    }).pipe(Effect.scoped),
  )

  it.live("stops listening and cuts its WebSockets when its scope closes", () =>
    Effect.gen(function* () {
      const service = yield* upstream
      const scope = yield* Scope.make()
      const gate = yield* openTo(service.socket).pipe(Scope.provide(scope))
      const { socket } = yield* upgrade(gate, { Origin: `http://127.0.0.1:${gate.port}` })
      yield* Scope.close(scope, Exit.void)
      yield* closed(socket).pipe(Effect.timeout("5 seconds"))
      const refused = yield* Effect.flip(send(gate, `/${gate.secret}/echo`))
      assert.match(String(refused), /ECONNREFUSED/)
    }).pipe(Effect.scoped),
  )
})
