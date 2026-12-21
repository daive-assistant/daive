import { randomBytes } from "node:crypto"
import {
  createServer,
  type IncomingHttpHeaders,
  type IncomingMessage,
  type OutgoingHttpHeaders,
  request,
  type Server,
  STATUS_CODES,
} from "node:http"
import type { AddressInfo } from "node:net"
import type { Duplex } from "node:stream"
import { PlatformMessages, Refused } from "@daive/sdk/contracts"
import {
  GATE_HEADERS,
  type GateDecision,
  type LoopbackGateOptions,
  type OpenLoopbackGate,
  passOf,
  responseHeadersOf,
} from "@daive/sdk/server"
import { Context, Effect, Layer, Queue, type Scope, Stream } from "effect"

/** The host every door listens on: this machine alone. */
const LOOPBACK = "127.0.0.1"

/**
 * Headers that are about one connection, never sent on by a proxy (RFC 9110, 7.6.1): Node writes
 * its own on each side. A WebSocket's `Connection` and `Upgrade` go on with its upgrade.
 */
const HOP_BY_HOP: ReadonlySet<string> = new Set([
  "connection",
  "keep-alive",
  "proxy-connection",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
])

const withoutHopByHop = <H extends Readonly<Record<string, unknown>>>(headers: H) =>
  Object.fromEntries(
    Object.entries(headers).filter(([name]) => !HOP_BY_HOP.has(name.toLowerCase())),
  ) as H

/** The headers of `decision` as Node writes them. */
const outgoing = (headers: Extract<GateDecision, { _tag: "Passed" }>["headers"]) =>
  headers as OutgoingHttpHeaders

/** A status line and headers, written raw on a socket that is no HTTP exchange any more. */
const rawHead = (
  status: number,
  headers: Readonly<Record<string, string | ReadonlyArray<string> | number | undefined>>,
): string => {
  const lines = [`HTTP/1.1 ${status} ${STATUS_CODES[status] ?? ""}`]
  for (const [name, value] of Object.entries(headers)) {
    if (value === undefined) continue
    for (const one of typeof value === "object" ? value : [value]) lines.push(`${name}: ${one}`)
  }
  return `${lines.join("\r\n")}\r\n\r\n`
}

/** Listens on `port` of `127.0.0.1` (`0`: one the system gives), or fails with why. */
const listen = (server: Server, port: number) =>
  Effect.callback<number, Error>((resume) => {
    const failed = (error: Error) => {
      server.off("listening", listening)
      resume(Effect.fail(error))
    }
    const listening = () => {
      server.off("error", failed)
      resume(Effect.succeed((server.address() as AddressInfo).port))
    }
    server.once("error", failed)
    server.once("listening", listening)
    server.listen({ port, host: LOOPBACK, exclusive: true })
  })

/** Stops listening and cuts every connection: those still HTTP and those that became WebSockets. */
const close = (server: Server, upgraded: ReadonlySet<Duplex>) =>
  Effect.callback<void>((resume) => {
    for (const socket of upgraded) socket.destroy()
    if (!server.listening) return resume(Effect.void)
    server.close(() => resume(Effect.void))
    server.closeAllConnections()
  })

/**
 * One door (`LoopbackGate` of the SDK): a server of `node:http` on `127.0.0.1` that decides each
 * request with `passOf` and sends what passes to the Unix socket `options.upstream`, streamed both
 * ways and never buffered, WebSockets included. Its answers carry `GATE_HEADERS`; what is refused
 * is answered at the door, with no body.
 */
const openGate = (options: LoopbackGateOptions) =>
  Effect.gen(function* () {
    const secret = randomBytes(32).toString("base64url")
    const cookies = options.cookies ?? []
    const upgraded = new Set<Duplex>()
    let count = 0
    const watchers = new Set<(count: number) => void>()
    const counted = (step: 1 | -1) => {
      count += step
      for (const watcher of watchers) watcher(count)
    }
    /** Counts one exchange until `done` is called, once. */
    const exchange = () => {
      counted(1)
      let open = true
      return () => {
        if (open) counted(-1)
        open = false
      }
    }
    const decide = (server: Server, message: IncomingMessage, websocket: boolean) =>
      passOf(
        {
          method: message.method ?? "GET",
          url: message.url ?? "",
          headers: message.headers,
          websocket,
        },
        { port: (server.address() as AddressInfo | null)?.port ?? -1, secret, cookies },
      )

    const make = (): Server => {
      const server = createServer({ requestTimeout: 0 })
      server.on("request", (incoming, answer) => {
        const decision = decide(server, incoming, false)
        if (decision._tag === "Refused") {
          answer.writeHead(decision.status, GATE_HEADERS).end()
          incoming.resume()
          return
        }
        const done = exchange()
        answer.once("close", done)
        const forward = request({
          socketPath: options.upstream,
          method: incoming.method ?? "GET",
          path: decision.path,
          headers: withoutHopByHop(outgoing(decision.headers)),
        })
        forward.on("response", (back) => {
          answer.writeHead(
            back.statusCode ?? 502,
            responseHeadersOf(
              withoutHopByHop(back.headers as IncomingHttpHeaders),
            ) as OutgoingHttpHeaders,
          )
          back.pipe(answer)
          back.on("error", () => answer.destroy())
        })
        forward.on("error", () => {
          if (answer.headersSent) answer.destroy()
          else answer.writeHead(502, GATE_HEADERS).end()
        })
        // Cut before its end (the page went away): the service's side is cut too.
        answer.once("close", () => {
          if (!answer.writableFinished) forward.destroy()
        })
        incoming.pipe(forward)
      })
      server.on("upgrade", (incoming: IncomingMessage, socket: Duplex, head: Buffer) => {
        socket.on("error", () => socket.destroy())
        const decision = decide(server, incoming, true)
        if (decision._tag === "Refused") {
          socket.end(rawHead(decision.status, { ...GATE_HEADERS, "content-length": 0 }))
          return
        }
        upgraded.add(socket)
        const done = exchange()
        socket.once("close", () => {
          upgraded.delete(socket)
          done()
        })
        const forward = request({
          socketPath: options.upstream,
          method: incoming.method ?? "GET",
          path: decision.path,
          headers: outgoing(decision.headers),
        })
        socket.once("close", () => forward.destroy())
        forward.once("upgrade", (back, upstream, backHead) => {
          upstream.on("error", () => socket.destroy())
          socket.once("close", () => upstream.destroy())
          upstream.once("close", () => socket.destroy())
          socket.write(rawHead(back.statusCode ?? 101, responseHeadersOf(back.headers)))
          if (backHead.length > 0) socket.write(backHead)
          if (head.length > 0) upstream.write(head)
          upstream.pipe(socket)
          socket.pipe(upstream)
        })
        // The service answered without upgrading: its answer goes back, its end closing the socket.
        forward.once("response", (back) => {
          socket.write(
            rawHead(back.statusCode ?? 502, {
              ...responseHeadersOf(withoutHopByHop(back.headers as IncomingHttpHeaders)),
              connection: "close",
            }),
          )
          back.pipe(socket)
        })
        forward.on("error", () => {
          if (socket.writable) socket.end(rawHead(502, { ...GATE_HEADERS, "content-length": 0 }))
          else socket.destroy()
        })
        forward.end()
      })
      return server
    }

    // The port it had, when it is free; else one the system gives.
    let server = make()
    const asked = options.port ?? 0
    const port = yield* listen(server, asked).pipe(
      Effect.catch((error) =>
        asked === 0
          ? Effect.fail(error)
          : Effect.suspend(() => {
              server = make()
              return listen(server, 0)
            }),
      ),
      Effect.mapError(() => new Refused({ message: PlatformMessages.text("gateRefused") })),
    )
    const listening = server
    yield* Effect.addFinalizer(() => close(listening, upgraded))

    const connections = Stream.callback<number>((queue) =>
      Effect.acquireRelease(
        Effect.sync(() => {
          const watcher = (now: number) => {
            Queue.offerUnsafe(queue, now)
          }
          Queue.offerUnsafe(queue, count)
          watchers.add(watcher)
          return watcher
        }),
        (watcher) => Effect.sync(() => watchers.delete(watcher)),
      ),
    ).pipe(Stream.changes)

    return {
      port,
      secret,
      url: `http://${LOOPBACK}:${port}/${secret}/`,
      connections,
    } satisfies OpenLoopbackGate
  })

/**
 * The doors of the plugins (`LoopbackGate` of the SDK, bound to each plugin by
 * `app/PluginEnvLive.ts`): each listens on `127.0.0.1` alone, on a port of its own that is never
 * Daive's, and lets through only what `passOf` passes. `LocalOnly` stays as it is: a page served
 * through a door is of another origin, which Daive's server refuses.
 */
export class LoopbackGates extends Context.Service<
  LoopbackGates,
  {
    readonly open: (
      options: LoopbackGateOptions,
    ) => Effect.Effect<OpenLoopbackGate, Refused, Scope.Scope>
  }
>()("@daive/core/server/platform/LoopbackGates") {
  static readonly layer: Layer.Layer<LoopbackGates> = Layer.succeed(
    LoopbackGates,
    LoopbackGates.of({
      open: Effect.fn("platform.LoopbackGates.open")(function* (options: LoopbackGateOptions) {
        return yield* openGate(options)
      }),
    }),
  )
}
