import { createServer } from "node:http"
import type { FakeWrite } from "@daive/sdk/contracts"
import {
  FakePush,
  FakeStore,
  FakeWrites,
  SandboxControl,
  type SandboxPlugin,
} from "@daive/sdk/sandbox"
import { NodeHttpServer, NodeServices } from "@effect/platform-node"
import {
  Clock,
  Context,
  Effect,
  FileSystem,
  Layer,
  type Schema,
  type Scope,
  SubscriptionRef,
} from "effect"
import { type Headers, HttpRouter, HttpServer, HttpServerRequest } from "effect/http"
import { FAKE_STORE_KEY, pluginFakeStoreOf } from "../server/FakeRemotes.ts"
import { makeFakePush } from "../server/fakePush.ts"

/** A request a served fake received, in the order it came. */
export interface FakeReceived {
  readonly method: string
  /** Its path and query, as the fake read it (`/api/v4/user?x=1`). */
  readonly url: string
  /** Its headers, the secret it carried included: a test may check it came, and where. */
  readonly headers: Headers.Headers
}

/** A plugin's fake remote served for its tests (`serveFake`). */
export interface ServedFake {
  /** Where it answers: `http://127.0.0.1:<port>`, a port of its own. */
  readonly url: string
  /** Every request it received, the first first. */
  readonly requests: ReadonlyArray<FakeReceived>
  /** Every write it took and recorded (`FakeWrites.record`), the first first. */
  readonly writes: ReadonlyArray<FakeWrite>
  /** Its world, in memory: `ref(key, …)` gives the very value its routes and cues hold. */
  readonly store: FakeStore["Service"]
  /** The connections its routes accepted: a test has it say something, or cuts them. */
  readonly push: FakePush["Service"]
}

/** A `FakeStore` in memory: one `SubscriptionRef` per key, gone with the test. */
const memoryStore = (): FakeStore["Service"] => {
  const refs = new Map<string, SubscriptionRef.SubscriptionRef<unknown>>()
  return FakeStore.of({
    ref: <A, I>(key: string, _schema: Schema.Codec<A, I>, initial: () => A) =>
      Effect.gen(function* () {
        if (!FAKE_STORE_KEY.test(key)) {
          return yield* Effect.die(new Error(`A fake store's key is a short name, not ${key}.`))
        }
        const known = refs.get(key)
        if (known !== undefined) return known as SubscriptionRef.SubscriptionRef<A>
        const made = yield* SubscriptionRef.make(initial())
        refs.set(key, made as SubscriptionRef.SubscriptionRef<unknown>)
        return made
      }),
  })
}

/**
 * The fake remote of a plugin's sandbox entry (`entry.remote`), served for its tests as the sandbox
 * serves it: a real HTTP server on `127.0.0.1`, on a port the system gives, its world in a
 * `FakeStore` in memory, and the writes it takes kept in `writes`. No fault, no Daive: its cues'
 * `refreshSources` does nothing, and a cue that plays a conversation, moves the clock, launches,
 * releases a session, sets the quota or writes past runs dies. Open
 * until the scope closes.
 */
export const serveFake = (entry: SandboxPlugin): Effect.Effect<ServedFake, never, Scope.Scope> =>
  Effect.gen(function* () {
    const remote = entry.remote
    if (remote === undefined) {
      return yield* Effect.die(new Error(`The sandbox entry of ${entry.id} has no fake remote.`))
    }
    const store = pluginFakeStoreOf(memoryStore())
    const push = makeFakePush()
    const requests: Array<FakeReceived> = []
    const writes: Array<FakeWrite> = []
    const services = yield* Layer.build(NodeServices.layer)
    const userHome = yield* FileSystem.FileSystem.pipe(
      Effect.flatMap((fs) => fs.makeTempDirectoryScoped({ prefix: "daive-fake-home-" })),
      Effect.provide(services),
      Effect.orDie,
    )
    const unavailable = (what: string) =>
      Effect.die(new Error(`A served fake has no sandbox to ${what}.`))
    const env = Context.make(FakeStore, store).pipe(
      Context.add(FakePush, push),
      Context.add(
        FakeWrites,
        FakeWrites.of({
          record: (write) =>
            Effect.map(Clock.currentTimeMillis, (at) => {
              writes.push({
                plugin: entry.id,
                kind: write.kind,
                ...(write.entity === undefined ? {} : { entity: write.entity }),
                body: JSON.parse(JSON.stringify(write.body) ?? "null") as unknown,
                at,
              })
            }),
          list: Effect.sync(() => writes.toReversed()),
        }),
      ),
      Context.add(
        SandboxControl,
        SandboxControl.of({
          refreshSources: () => Effect.void,
          userHome,
          playConversation: () => unavailable("play a conversation in"),
          advanceClock: () => unavailable("move the clock of"),
          launch: () => unavailable("launch in"),
          ended: () => unavailable("follow a run of"),
          releaseOne: () => unavailable("release a session of"),
          setQuota: () => unavailable("set the quota of"),
          addPastRuns: () => unavailable("write the past runs of"),
        }),
      ),
      Context.merge(services),
    )
    // Every request, recorded before the fake's routes answer it.
    const recorded = HttpRouter.middleware(
      Effect.succeed((httpEffect) =>
        Effect.flatMap(HttpServerRequest.HttpServerRequest, (request) => {
          requests.push({ method: request.method, url: request.url, headers: request.headers })
          return httpEffect
        }),
      ),
      { global: true },
    )
    const built = yield* Layer.build(
      HttpRouter.serve(Layer.mergeAll(remote.routes, recorded), {
        disableListenLog: true,
        disableLogger: true,
      }).pipe(
        Layer.provideMerge(NodeHttpServer.layer(createServer, { port: 0, host: "127.0.0.1" })),
        Layer.provide(Layer.succeedContext(env)),
      ),
    ).pipe(Effect.orDie)
    const { address } = Context.get(built, HttpServer.HttpServer)
    const port = address._tag === "UnixPathAddress" ? 0 : address.port
    return { url: `http://127.0.0.1:${port}`, requests, writes, store, push }
  })
