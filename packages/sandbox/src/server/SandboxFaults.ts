import type { Duplex } from "node:stream"
import type { ScriptedHub } from "@daive/core/composition"
import {
  activeFaults,
  faultKeyOf,
  Refused,
  type RemoteFault,
  remoteFaultOf,
  type SandboxFault,
  type SandboxFaultInput,
  type SandboxFaultKey,
  SandboxMessages,
  withFault,
  withoutFault,
} from "@daive/sdk/contracts"
import { NodeHttpServerRequest } from "@effect/platform-node"
import { Clock, Context, Effect, Layer, type Stream, SubscriptionRef } from "effect"
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http"
import { remotePlanOf } from "./faultPlan.ts"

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
 * The faults of a sandbox: each fake remote slowed down or failing, the web's sockets cut for a
 * while, every scripted turn failing or hitting the quota. Each holds until removed, but a cut
 * socket, which comes back by itself. The fake remotes go through `RemoteFaultMiddleware`, the
 * app's routes through `SocketFaultMiddleware`; the scripted Claude Code reads
 * `ScriptedHub.turnFault`.
 */
export class SandboxFaults extends Context.Service<
  SandboxFaults,
  {
    readonly list: Effect.Effect<ReadonlyArray<SandboxFault>>
    readonly changes: Stream.Stream<ReadonlyArray<SandboxFault>>
    /** Refused for a plugin whose fake remote the sandbox does not serve. */
    readonly set: (input: SandboxFaultInput) => Effect.Effect<void, Refused>
    readonly clear: (key: SandboxFaultKey) => Effect.Effect<void>
    /** The fault of the fake remote of `plugin`, if any. */
    readonly remoteOf: (plugin: string) => Effect.Effect<RemoteFault | undefined>
    /** Whether the web's sockets are cut now. */
    readonly socketCut: Effect.Effect<boolean>
    /** Remembers an open WebSocket, to cut it with the others. */
    readonly track: (socket: Duplex) => void
  }
>()("@daive/sandbox/server/SandboxFaults") {
  static readonly layer = (options: {
    readonly hub: ScriptedHub
    /** The plugins whose fake remote the sandbox serves. */
    readonly remotes: ReadonlyArray<string>
  }): Layer.Layer<SandboxFaults> =>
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
            if (input._tag === "Remote" && !options.remotes.includes(input.plugin)) {
              return yield* new Refused({
                message: SandboxMessages.text("noRemote", { plugin: input.plugin }),
              })
            }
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
          remoteOf: Effect.fn("sandbox.SandboxFaults.remoteOf")(function* (plugin: string) {
            return remoteFaultOf(yield* current, plugin)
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
 * The middleware every route of the fake remote of `plugin` goes through: its latency, then its
 * world, an error status, or no answer at all.
 */
export const RemoteFaultMiddleware = (plugin: string) =>
  HttpRouter.middleware(
    Effect.gen(function* () {
      const faults = yield* SandboxFaults
      return (httpEffect) =>
        Effect.gen(function* () {
          const plan = remotePlanOf(yield* faults.remoteOf(plugin))
          if (plan.delayMs > 0) yield* Effect.sleep(plan.delayMs)
          if (plan.answer === "pass") return yield* httpEffect
          if (plan.answer === "drop") {
            socketOf(yield* HttpServerRequest.HttpServerRequest)?.destroy()
            return HttpServerResponse.empty({ status: 503 })
          }
          return HttpServerResponse.jsonUnsafe(plan.answer.body, {
            status: plan.answer.status,
            headers: plan.answer.headers,
          })
        })
    }),
    { global: true },
  )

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
