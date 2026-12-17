import { readFileSync } from "node:fs"
import { createRequire } from "node:module"
import { join, resolve } from "node:path"
import { pathToFileURL } from "node:url"

/**
 * Asks the Daive at the address given what its plugins are and what their stores hold, over its
 * RPCs as its interface does, and prints it as JSON:
 * `{ plugins: [{ id, state, error }], stores: [{ owner, kinds: [{ kind, rows }], bytes }],
 *    declared: [{ id, kinds }], catalog: { targetKinds, actionKinds } }`. For `pack-check.mjs`, which reads what an installed sandbox
 * answers.
 *
 *   node scripts/pack-check-plugins.mjs <server url> <origin> <access file>
 *     <installed @daive/core folder> [<installed plugin folder>…]
 *
 * `origin` is the sandbox's own interface's (its `webUrl`): the server answers its local interface
 * only (`LocalOnly`), and asking from anywhere else is refused, as it should be. `access file` is
 * where its launcher keeps the run's access token (the run file's `accessFile`): every RPC asks
 * for it. The modules are
 * the installed ones, resolved from the installed core: what is proven is that its published
 * contracts and their dependencies talk to the server it runs. `declared` is what each plugin
 * folder given declares as its store (`defineServerPlugin({ store })`, read from its installed
 * `./server` entry, as the host reads it): a store whose rows are counted was opened by the
 * installed core, `node:sqlite` included. `catalog` is the kinds the first answer of `WatchCatalog`
 * names, of targets and of actions: what the installed plugins registered in the installed core.
 */
const [url, origin, accessFile, core, ...pluginFolders] = process.argv.slice(2)
if (url === undefined || origin === undefined || accessFile === undefined || core === undefined) {
  console.error(
    "Usage: pack-check-plugins.mjs <server url> <origin> <access file> <installed @daive/core folder> [<installed plugin folder>…]",
  )
  process.exit(2)
}
const token = readFileSync(accessFile, "utf8").trim()

const fromCore = createRequire(resolve(core, "package.json"))
const fromSdk = createRequire(fromCore.resolve("@daive/sdk/contracts"))
const load = (require, specifier) => import(pathToFileURL(require.resolve(specifier)).href)

const { CORE_RPC_PATH, CoreRpcs } = await load(fromCore, "@daive/sdk/contracts")
const { NodeSocket } = await load(fromCore, "@effect/platform-node")
const { Effect, Layer, Option, Stream } = await load(fromSdk, "effect")
const { RpcClient, RpcSerialization } = await load(fromSdk, "effect/rpc")

/** The kinds each plugin given declares in its store, for those that declare one. */
const declared = []
for (const folder of pluginFolders) {
  const json = JSON.parse(readFileSync(join(folder, "package.json"), "utf8"))
  const { id } = JSON.parse(readFileSync(join(folder, "daive-plugin.json"), "utf8"))
  const entry = json.exports?.["./server"]
  if (typeof entry !== "string") continue
  const { default: plugin } = await import(pathToFileURL(join(folder, entry)).href)
  if (plugin?.store !== undefined) declared.push({ id, kinds: Object.keys(plugin.store.kinds) })
}

const protocol = RpcClient.layerProtocolSocket().pipe(
  Layer.provide(
    NodeSocket.layerWebSocket(`${url.replace(/^http/, "ws")}${CORE_RPC_PATH}`, {
      headers: { origin, authorization: `Bearer ${token}` },
    }),
  ),
  Layer.provide(RpcSerialization.layerJson),
)
const program = Effect.gen(function* () {
  const client = yield* RpcClient.make(CoreRpcs).pipe(Effect.provide(yield* Layer.build(protocol)))
  const first = yield* client.WatchPlugins().pipe(Stream.runHead)
  const plugins = Option.getOrElse(first, () => []).map(({ manifest, state, error }) => ({
    id: manifest.id,
    state,
    error,
  }))
  const stores = yield* client.ListStoreInfo()
  const snapshot = yield* client.WatchCatalog().pipe(Stream.runHead)
  const catalog = Option.match(snapshot, {
    onNone: () => null,
    onSome: ({ targetKinds, actionKinds }) => ({
      targetKinds: targetKinds.map(({ kind }) => kind),
      actionKinds: actionKinds.map(({ kind }) => kind),
    }),
  })
  return { plugins, stores, declared, catalog }
}).pipe(Effect.scoped, Effect.timeout("30 seconds"))

Effect.runPromise(program).then(
  (answer) => {
    console.log(JSON.stringify(answer))
    process.exit(0)
  },
  (error) => {
    console.error(String(error))
    process.exit(1)
  },
)
