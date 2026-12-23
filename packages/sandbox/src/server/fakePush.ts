import { randomUUID } from "node:crypto"
import type { Duplex } from "node:stream"
import { FakePush } from "@daive/sdk/sandbox"
import { Effect } from "effect"
import { HttpServerRequest, HttpServerResponse } from "effect/http"
import { Socket } from "effect/socket"
import { socketOf } from "./socketOf.ts"

/** An open connection of a fake remote. */
interface Connection {
  readonly say: (message: unknown) => Effect.Effect<void>
  /** The connection of the machine under it, to cut it without a word. */
  readonly under: Duplex | null
}

/** What a client said: its JSON, or its text when it is none. */
const saidIn = (text: string): unknown => {
  try {
    return JSON.parse(text) as unknown
  } catch {
    return text
  }
}

/** The connections of the fake remote of one plugin (`FakePush`), in memory. */
export const makeFakePush = (): FakePush["Service"] => {
  const tickets = new Set<string>()
  /** The one that is told next, first. */
  let connections: ReadonlyArray<Connection> = []
  const received: Array<unknown> = []
  return FakePush.of({
    ticket: Effect.sync(() => {
      const ticket = randomUUID()
      tickets.add(ticket)
      return ticket
    }),
    accept: ({ hello }) =>
      Effect.gen(function* () {
        const request = yield* HttpServerRequest.HttpServerRequest
        const ticket = new URL(request.url, "http://127.0.0.1").searchParams.get("ticket")
        if (ticket === null || !tickets.delete(ticket)) {
          return HttpServerResponse.empty({ status: 401 })
        }
        const socket = yield* request.upgrade
        const pull = yield* Socket.readerString(socket)
        const writer = yield* socket.writer
        const connection: Connection = {
          say: (message) => Effect.ignore(writer.write(JSON.stringify(message))),
          under: socketOf(request),
        }
        yield* Effect.acquireRelease(
          Effect.sync(() => {
            connections = [...connections, connection]
          }),
          () =>
            Effect.sync(() => {
              connections = connections.filter((one) => one !== connection)
            }),
        )
        yield* connection.say(hello(connections.length))
        // Until it closes, which every end of it says as a failure.
        yield* Effect.forever(
          Effect.map(pull, (texts) => {
            received.push(...texts.map(saidIn))
          }),
        ).pipe(Effect.ignore)
        return HttpServerResponse.empty()
      }).pipe(
        Effect.scoped,
        Effect.catch(() => Effect.succeed(HttpServerResponse.empty({ status: 400 }))),
      ),
    push: (message) =>
      Effect.suspend(() => {
        const [next, ...others] = connections
        if (next === undefined) return Effect.succeed(false)
        connections = [...others, next]
        return Effect.as(next.say(message), true)
      }),
    received: Effect.sync(() => [...received]),
    open: Effect.sync(() => connections.length),
    drop: Effect.sync(() => {
      for (const { under } of connections) under?.destroy()
    }),
  })
}
