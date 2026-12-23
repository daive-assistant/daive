import { createServer } from "node:http"
import { join } from "node:path"
import type { Home } from "@daive/core/composition"
import { FakeWrite } from "@daive/sdk/contracts"
import {
  FakePush,
  FakeStore,
  FakeWrites,
  type SandboxEnv,
  type SandboxPlugin,
} from "@daive/sdk/sandbox"
import type { FileSpec } from "@daive/sdk/server"
import { NodeHttpServer } from "@effect/platform-node"
import { Clock, Context, Effect, Exit, Layer, Schema, Scope, Stream, SubscriptionRef } from "effect"
import { HttpMiddleware, HttpRouter, HttpServer } from "effect/http"
import { remotePlanOf } from "./faultPlan.ts"
import { RemoteFaultMiddleware, SandboxFaults } from "./SandboxFaults.ts"

/**
 * The fake remotes of a sandbox and their worlds: each plugin's fake remote served on
 * `127.0.0.1`, on a port of its own, kept in `<home>/remotes.json` so that a sandbox started again
 * on its home serves it where the plugin's settings (seeded once) point; and each plugin's fake
 * world, kept in `<home>/fakes/<plugin>/`, with the writes it took. Nothing here names a plugin:
 * they are the loaded entries'.
 */

/** The port of each plugin's fake remote, by plugin id: `<home>/remotes.json` v1. */
export const REMOTES_FILE = "remotes.json"
const RemotesFile = Schema.Struct({
  version: Schema.Literal(1),
  ports: Schema.Record(Schema.String, Schema.Int),
})
export const REMOTES_FILE_SPEC: FileSpec<typeof RemotesFile.Type, typeof RemotesFile.Encoded> = {
  schema: RemotesFile,
  version: 1,
  empty: { version: 1, ports: {} },
}

/** Where the fake worlds are kept: `<home>/fakes/<plugin>/<key>.json`. */
export const FAKES_FOLDER = "fakes"

/** A key of a `FakeStore`: the name of its file under `<home>/fakes/<plugin>/`. */
export const FAKE_STORE_KEY = /^[a-z0-9][a-z0-9_-]{0,63}$/

/**
 * Ports a fake remote never takes: those of the Daive and the tools the person runs every day (as
 * the `daive` command's launcher holds them). The system's own choice is never one of them; a
 * port kept from before that is one is not asked again.
 */
export const FORBIDDEN_REMOTE_PORTS: ReadonlyArray<number> = [3101, 5273, 7101, 9273]

/** The address of a fake remote on `port`: loopback only. */
export const remoteAddressOf = (port: number): string => `http://127.0.0.1:${port}`

/** The port to ask for a fake remote that had `kept` on this home: it again, or any free one (0). */
export const askedPortOf = (kept: number | undefined): number =>
  kept === undefined || kept <= 0 || kept > 65535 || FORBIDDEN_REMOTE_PORTS.includes(kept)
    ? 0
    : kept

/**
 * `values` with every text that starts with `from` (a fake remote's former address) starting with
 * `to` instead: only the keys that change. Pure.
 */
export const followedRemote = (
  values: Readonly<Record<string, unknown>>,
  from: string,
  to: string,
): Record<string, string> =>
  Object.fromEntries(
    Object.entries(values).flatMap(([key, value]) =>
      typeof value === "string" && (value === from || value.startsWith(`${from}/`))
        ? [[key, `${to}${value.slice(from.length)}`]]
        : [],
    ),
  )

/**
 * The `FakeStore` of `plugin`: each key a `SubscriptionRef` written to its file on every change,
 * and once more when `scope` closes, so that the last change survives a stop.
 */
export const fakeStoreOf = (
  home: Home["Service"],
  plugin: string,
  scope: Scope.Scope,
): FakeStore["Service"] => {
  const refs = new Map<string, SubscriptionRef.SubscriptionRef<unknown>>()
  const folder = join(FAKES_FOLDER, plugin)
  const ref = <A, I>(key: string, schema: Schema.Codec<A, I>, initial: () => A) =>
    Effect.gen(function* () {
      if (!FAKE_STORE_KEY.test(key)) {
        return yield* Effect.die(new Error(`A fake store's key is a short name, not ${key}.`))
      }
      const known = refs.get(key)
      // One key holds one value, of the schema it was first asked with.
      if (known !== undefined) return known as SubscriptionRef.SubscriptionRef<A>
      yield* home.folder(folder)
      const file = yield* Effect.orDie(
        home.file(join(folder, `${key}.json`), {
          schema: Schema.Struct({ version: Schema.Literal(1), value: schema }),
          version: 1,
          empty: { version: 1 as const, value: initial() },
        }),
      )
      const made = yield* SubscriptionRef.make((yield* file.read).value)
      // Every value it takes, from the one it holds now: a change made before the fiber
      // subscribes is its first value, so none is lost.
      yield* SubscriptionRef.changes(made).pipe(
        Stream.runForEach((value) => file.write({ version: 1, value })),
        Effect.forkIn(scope, { startImmediately: true }),
      )
      yield* Scope.addFinalizer(
        scope,
        Effect.flatMap(SubscriptionRef.get(made), (value) => file.write({ version: 1, value })),
      )
      refs.set(key, made as SubscriptionRef.SubscriptionRef<unknown>)
      return made
    }).pipe(Effect.withSpan("sandbox.FakeStore.ref", { attributes: { plugin, key } }))
  return FakeStore.of({ ref })
}

/** The key of a plugin's fake store that holds its fake writes: the sandbox's, never the plugin's. */
export const FAKE_WRITES_KEY = "writes"

/** How many fake writes are kept per plugin: the latest. */
export const FAKE_WRITES_KEPT = 1000

const FakeWritesValue = Schema.Array(FakeWrite)

/** `store` as a plugin's fake, seed and cues are given it: the key of the fake writes dies. */
export const pluginFakeStoreOf = (store: FakeStore["Service"]): FakeStore["Service"] =>
  FakeStore.of({
    ref: (key, schema, initial) =>
      key === FAKE_WRITES_KEY
        ? Effect.die(new Error(`The fake store's key ${key} is the sandbox's own.`))
        : store.ref(key, schema, initial),
  })

/** What a write's body is kept as: plain JSON, what the file and the Devtools can hold. */
const plainJsonOf = (body: unknown): unknown => {
  const json = JSON.stringify(body)
  return json === undefined ? null : (JSON.parse(json) as unknown)
}

/**
 * The `FakeWrites` of `plugin`, kept in its fake store under `FAKE_WRITES_KEY` (the latest
 * `FAKE_WRITES_KEPT`). Listing a plugin that never recorded one creates nothing: `kept` says
 * whether a file of an earlier run holds some.
 */
export const fakeWritesOf = (
  store: FakeStore["Service"],
  plugin: string,
  kept: Effect.Effect<boolean>,
): FakeWrites["Service"] => {
  let opened = false
  const writes = Effect.suspend(() => {
    opened = true
    return store.ref(FAKE_WRITES_KEY, FakeWritesValue, () => [])
  })
  return FakeWrites.of({
    record: (write) =>
      Effect.gen(function* () {
        const held = yield* writes
        const at = yield* Clock.currentTimeMillis
        const recorded: FakeWrite = {
          plugin,
          kind: write.kind,
          ...(write.entity === undefined ? {} : { entity: write.entity }),
          body: plainJsonOf(write.body),
          at,
        }
        yield* SubscriptionRef.update(held, (all) => [...all, recorded].slice(-FAKE_WRITES_KEPT))
      }).pipe(
        Effect.withSpan("sandbox.FakeWrites.record", { attributes: { plugin, kind: write.kind } }),
      ),
    list: Effect.gen(function* () {
      if (!opened && !(yield* kept)) return []
      return (yield* SubscriptionRef.get(yield* writes)).toReversed()
    }).pipe(Effect.withSpan("sandbox.FakeWrites.list", { attributes: { plugin } })),
  })
}

/** How many times a fake remote asks the system for another port it may take. */
const PORT_TRIES = 3

/**
 * Serves `remote`, the fake remote of `plugin`, on `127.0.0.1` until `scope` closes, through its
 * faults (`RemoteFaultMiddleware`), its open connections cut (`FakePush`) once it is unreachable: on `port`, or any free one when it is taken or 0. Gives the
 * port it listens on, never a forbidden one.
 */
export const serveRemote = (options: {
  readonly plugin: string
  readonly remote: NonNullable<SandboxPlugin["remote"]>
  readonly env: Context.Context<SandboxEnv>
  readonly faults: SandboxFaults["Service"]
  readonly port: number
  readonly scope: Scope.Scope
}): Effect.Effect<number> =>
  Effect.gen(function* () {
    yield* options.faults.changes.pipe(
      Stream.mapEffect(() => options.faults.remoteOf(options.plugin)),
      Stream.filter((fault) => remotePlanOf(fault).answer === "drop"),
      Stream.runForEach(() => Context.get(options.env, FakePush).drop),
      Effect.forkIn(options.scope, { startImmediately: true }),
    )
    const listen = (port: number) =>
      Effect.gen(function* () {
        const own = yield* Scope.fork(options.scope)
        const built = yield* Layer.build(
          HttpRouter.serve(
            Layer.mergeAll(options.remote.routes, RemoteFaultMiddleware(options.plugin)),
            { disableListenLog: true, disableLogger: true },
          ).pipe(
            // Loopback only: a fake remote is for the sandbox's own plugins.
            Layer.provideMerge(NodeHttpServer.layer(createServer, { port, host: "127.0.0.1" })),
            Layer.provide(Layer.succeedContext(options.env)),
            // An outside service is not in Daive's traces, nor are the tickets it is asked with.
            Layer.provide(Layer.succeed(HttpMiddleware.TracerDisabledWhen, () => true)),
            Layer.provide(Layer.succeed(SandboxFaults, options.faults)),
          ),
        ).pipe(
          Scope.provide(own),
          Effect.onExit((exit) => (Exit.isFailure(exit) ? Scope.close(own, exit) : Effect.void)),
        )
        const { address } = Context.get(built, HttpServer.HttpServer)
        const listening = address._tag === "UnixPathAddress" ? 0 : address.port
        if (FORBIDDEN_REMOTE_PORTS.includes(listening) || listening === 0) {
          yield* Scope.close(own, Exit.void)
          return null
        }
        return listening
      })
    const first =
      options.port === 0
        ? yield* listen(0)
        : yield* listen(options.port).pipe(Effect.catchCause(() => listen(0)))
    if (first !== null) return first
    for (let tries = 1; tries < PORT_TRIES; tries++) {
      const next = yield* listen(0)
      if (next !== null) return next
    }
    return yield* Effect.die(
      new Error(`The fake remote of ${options.plugin} found no port it may take.`),
    )
  }).pipe(Effect.orDie)
