import { createServer } from "node:http"
import { NodeHttpServer } from "@effect/platform-node"
import { Context, Effect, Layer, SubscriptionRef } from "effect"
import { HttpRouter, HttpServer, HttpServerResponse } from "effect/http"
import { answer, type FakeWritten, tokenOf, write } from "../src/sandbox/fake.ts"
import type { FakeWorld } from "../src/sandbox/state.ts"
import { initialWorld } from "../src/sandbox/world.ts"

/** A request the fake received, as the tests read it: never its token. */
export interface Received {
  readonly method: string
  readonly url: string
  /** It carried the token the fake accepts, in its `Authorization` header. */
  readonly authorized: boolean
}

/** A write the fake took, as the sandbox records it: what, on which merge request, the body sent. */
export interface Taken {
  readonly kind: string
  /** GitLab's global id of the merge request. */
  readonly mr: string
  readonly body: unknown
}

/**
 * The sandbox's fake GitLab as the plugin's tests run it: a real HTTP server on 127.0.0.1, on a
 * port of its own, its world in memory. It answers the reads, and takes the one write the plugin
 * sends (`write`), which it keeps in `writes`. Never a real instance. Open until the scope closes.
 */
export const fakeGitLab = Effect.gen(function* () {
  const world = yield* SubscriptionRef.make<FakeWorld>(initialWorld(Date.now()))
  const requests: Array<Received> = []
  const writes: Array<Taken> = []
  const routes = HttpRouter.add("*", "/api/v4/*", (request) =>
    Effect.gen(function* () {
      const held = yield* SubscriptionRef.get(world)
      requests.push({
        method: request.method,
        url: request.url,
        authorized: request.headers.authorization === `Bearer ${held.token}`,
      })
      const asked = {
        method: request.method,
        url: request.url,
        token: tokenOf(request.headers),
        host: request.headers.host ?? "127.0.0.1",
      }
      let found = answer(held, asked)
      if (request.method !== "GET") {
        const body = yield* request.json.pipe(Effect.orElseSucceed(() => null))
        const written: FakeWritten = yield* SubscriptionRef.modify(world, (now) => {
          const result = write(now, { ...asked, body }, new Date().toISOString())
          return [result, result.world ?? now]
        })
        if (written.write !== undefined) {
          writes.push({
            kind: written.write.kind,
            mr: String(written.write.mr.id),
            body: written.write.body,
          })
        }
        found = written.answer
      }
      return HttpServerResponse.jsonUnsafe(found.body, {
        status: found.status,
        ...(found.headers === undefined ? {} : { headers: found.headers }),
      })
    }),
  )
  const built = yield* Layer.build(
    HttpRouter.serve(routes, { disableLogger: true, disableListenLog: true }).pipe(
      Layer.provideMerge(NodeHttpServer.layer(createServer, { port: 0, host: "127.0.0.1" })),
    ),
  ).pipe(Effect.orDie)
  const { address } = Context.get(built, HttpServer.HttpServer)
  const port = "port" in address ? address.port : 0
  return {
    url: `http://127.0.0.1:${port}`,
    world,
    requests,
    writes,
    /** Moves the world: what GitLab says from the next request on. */
    change: (f: (held: FakeWorld, now: number) => FakeWorld) =>
      SubscriptionRef.update(world, (held) => f(held, Date.now())),
  }
})
