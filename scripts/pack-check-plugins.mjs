import { createRequire } from "node:module"
import { resolve } from "node:path"
import { pathToFileURL } from "node:url"

/**
 * Asks the Daive at the address given what its plugins are, over its RPCs as its interface does,
 * and prints them as JSON: `[{ id, state, error }]`. For `pack-check.mjs`, which reads what an
 * installed sandbox answers.
 *
 *   node scripts/pack-check-plugins.mjs <server url> <origin> <installed @daive/core folder>
 *
 * `origin` is the sandbox's own interface's (its `webUrl`): the server answers its local interface
 * only (`LocalOnly`), and asking from anywhere else is refused, as it should be. The modules are
 * the installed ones, resolved from the installed core: what is proven is that its published
 * contracts and their dependencies talk to the server it runs.
 */
const [url, origin, core] = process.argv.slice(2)
if (url === undefined || origin === undefined || core === undefined) {
  console.error(
    "Usage: pack-check-plugins.mjs <server url> <origin> <installed @daive/core folder>",
  )
  process.exit(2)
}

const fromCore = createRequire(resolve(core, "package.json"))
const fromSdk = createRequire(fromCore.resolve("@daive/sdk/contracts"))
const load = (require, specifier) => import(pathToFileURL(require.resolve(specifier)).href)

const { CORE_RPC_PATH, CoreRpcs } = await load(fromCore, "@daive/sdk/contracts")
const { NodeSocket } = await load(fromCore, "@effect/platform-node")
const { Effect, Layer, Option, Stream } = await load(fromSdk, "effect")
const { RpcClient, RpcSerialization } = await load(fromSdk, "effect/rpc")

const protocol = RpcClient.layerProtocolSocket().pipe(
  Layer.provide(
    NodeSocket.layerWebSocket(`${url.replace(/^http/, "ws")}${CORE_RPC_PATH}`, {
      headers: { origin },
    }),
  ),
  Layer.provide(RpcSerialization.layerJson),
)
const program = Effect.gen(function* () {
  const client = yield* RpcClient.make(CoreRpcs).pipe(Effect.provide(yield* Layer.build(protocol)))
  const first = yield* client.WatchPlugins().pipe(Stream.runHead)
  return Option.getOrElse(first, () => []).map(({ manifest, state, error }) => ({
    id: manifest.id,
    state,
    error,
  }))
}).pipe(Effect.scoped, Effect.timeout("30 seconds"))

Effect.runPromise(program).then(
  (plugins) => {
    console.log(JSON.stringify(plugins))
    process.exit(0)
  },
  (error) => {
    console.error(String(error))
    process.exit(1)
  },
)
