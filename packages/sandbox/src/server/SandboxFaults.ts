import type { Duplex } from "node:stream"
import type { ScriptedHub } from "@daive/core/composition"
import {
  activeFaults,
  faultKeyOf,
  type SandboxFault,
  type SandboxFaultInput,
  type SandboxFaultKey,
  withFault,
  withoutFault,
} from "@daive/sdk/contracts"
import { NodeHttpServerRequest } from "@effect/platform-node"
import { Clock, Context, Effect, Layer, type Stream, SubscriptionRef } from "effect"
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http"

/** How long after `SetFault` answers the socket is cut: its answer reaches the web first. */
const CUT_AFTER_MS = 150

/** The connection under `request`, when a Node server serves it. */
const socketOf = (request: HttpServerRequest.HttpServerRequest): Duplex | null => {
  try {
    return NodeHttpServerRequest.toIncomingMessage(request).socket
  } catch {
    return null
  }
}

/**
 * The faults of a sandbox: the web's sockets cut for a while, every scripted turn failing or
 * hitting the quota. Each holds until removed, but a cut socket, which comes back by itself. The
 * app's routes go through `SocketFaultMiddleware`; the scripted Claude Code reads
 * `ScriptedHub.turnFault`.
 */
export class SandboxFaults extends Context.Service<
  SandboxFaults,
  {
    readonly list: Effect.Effect<ReadonlyArray<SandboxFault>>
    readonly changes: Stream.Stream<ReadonlyArray<SandboxFault>>
    readonly set: (input: SandboxFaultInput) => Effect.Effect<void>
    readonly clear: (key: SandboxFaultKey) => Effect.Effect<void>
    /** Whether the web's sockets are cut now. */
    readonly socketCut: Effect.Effect<boolean>
    /** Remembers an open WebSocket, to cut it with the others. */
    readonly track: (socket: Duplex) => void
  }
>()("@daive/sandbox/server/SandboxFaults") {
  static readonly layer = (options: { readonly hub: ScriptedHub }): Layer.Layer<SandboxFaults> =>
    Layer.effect(
      SandboxFaults,
      Effect.gen(function* () {
        const ref = yield* SubscriptionRef.make<ReadonlyArray<SandboxFault>>([])
        const scope = yield* Effect.scope
        const sockets = new Set<Duplex>()
        const current = Effect.flatMap(Clock.currentTimeMillis, (now) =>
          Effect.map(SubscriptionRef.get(ref), (faults) => activeFaults(faults, now)),
        )
        const turnsFrom = (faults: ReadonlyArray<SandboxFault>) => {
          const turn = faults.find((one) => one._tag === "Turn")
          options.hub.turnFault = turn?._tag === "Turn" ? turn.outcome : null
        }
        const cut = Effect.sync(() => {
          for (const socket of sockets) socket.destroy()
          sockets.clear()
        })
        return SandboxFaults.of({
          list: current,
          changes: SubscriptionRef.changes(ref),
          set: Effect.fn("sandbox.SandboxFaults.set")(function* (input: SandboxFaultInput) {
            const now = yield* Clock.currentTimeMillis
            turnsFrom(
              yield* SubscriptionRef.updateAndGet(ref, (held) =>
                withFault(activeFaults(held, now), input, now),
              ),
            )
            if (input._tag !== "Socket") return
            yield* Effect.sleep(CUT_AFTER_MS).pipe(
              Effect.andThen(cut),
              Effect.forkIn(scope, { startImmediately: true }),
            )
            // Over by itself: nothing could reach the sandbox to remove it meanwhile.
            yield* Effect.sleep(input.seconds * 1000).pipe(
              Effect.andThen(Clock.currentTimeMillis),
              Effect.flatMap((end) =>
                SubscriptionRef.update(ref, (held) => activeFaults(held, end)),
              ),
              Effect.forkIn(scope, { startImmediately: true }),
            )
          }),
          clear: Effect.fn("sandbox.SandboxFaults.clear")(function* (key: SandboxFaultKey) {
            const now = yield* Clock.currentTimeMillis
            turnsFrom(
              yield* SubscriptionRef.updateAndGet(ref, (held) =>
                withoutFault(activeFaults(held, now), key),
              ),
            )
          }),
          socketCut: Effect.map(current, (faults) =>
            faults.some((one) => faultKeyOf(one)._tag === "Socket"),
          ),
          track: (socket) => {
            sockets.add(socket)
            socket.once("close", () => sockets.delete(socket))
          },
        })
      }),
    )
}

/**
 * The middleware of the app's routes: while the socket is cut, a WebSocket is refused (503) and
 * the web keeps trying; otherwise it is remembered, to be cut with the others.
 */
export const SocketFaultMiddleware = HttpRouter.middleware(
  Effect.gen(function* () {
    const faults = yield* SandboxFaults
    return (httpEffect) =>
      Effect.gen(function* () {
        const request = yield* HttpServerRequest.HttpServerRequest
        if (request.headers.upgrade?.toLowerCase() !== "websocket") return yield* httpEffect
        if (yield* faults.socketCut) return HttpServerResponse.empty({ status: 503 })
        const socket = socketOf(request)
        if (socket !== null) faults.track(socket)
        return yield* httpEffect
      })
  }),
  { global: true },
)
