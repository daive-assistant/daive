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
 * folder given declares as its store (`defineServerPlugin(plugin, { store })`, read from its installed
 * `./server` entry, as the host reads it): a store whose rows are counted was opened by the
 * installed core, `node:sqlite` included. `catalog` is the kinds the first answer of `WatchCatalog`
 * names, of targets and of actions: what the installed plugins registered in the installed core.
 *
 *   … --launch <kind>:<name> …   also launches that action as I would from its dialog
 *
 * With `--launch`, the answer also holds `launched: { subject, status, outputs, declared, error,
 * log }`: the action is found in the catalog, planned on the sandbox's first workspace as the
 * launch dialog plans it (`plan` of the installed contracts), launched (`Launch`, as me), and
 * followed until its run ended (`WatchRun`); `declared` is the names of the outputs it declares,
 * `log` its run's log. A plan that still needs something is said with its needs, and nothing is
 * launched.
 *
 *   … --call <plugin id> <module> <group> <rpc> [--payload <json>] …   also calls that RPC
 *
 * With `--call`, the answer also holds `called`: what the RPC `rpc` answered to the payload given
 * (none without `--payload`), its group being the export `group` of `module`, the file both sides of the plugin
 * import (a TypeScript source, for a plugin written in the project).
 */
const args = process.argv.slice(2)
/** Takes the option `name` and its `count` values out of `args`: `null` when it is not there. */
const takeOption = (name, count) => {
  const at = args.indexOf(name)
  return at === -1 ? null : args.splice(at, 1 + count).slice(1)
}
const launchKey = takeOption("--launch", 1)?.join("") ?? null
const call = takeOption("--call", 4)
const payload = takeOption("--payload", 1)?.[0]
const [url, origin, accessFile, core, ...pluginFolders] = args
if (
  url === undefined ||
  origin === undefined ||
  accessFile === undefined ||
  core === undefined ||
  (launchKey !== null && !/^[^:]+:.+$/.test(launchKey)) ||
  (call !== null && call.length !== 4)
) {
  console.error(
    "Usage: pack-check-plugins.mjs <server url> <origin> <access file> <installed @daive/core folder> [<installed plugin folder>…] [--launch <kind>:<name>] [--call <plugin id> <module> <group> <rpc> [--payload <json>]]",
  )
  process.exit(2)
}
const token = readFileSync(accessFile, "utf8").trim()

const fromCore = createRequire(resolve(core, "package.json"))
const fromSdk = createRequire(fromCore.resolve("@daive/sdk/contracts"))
const load = (require, specifier) => import(pathToFileURL(require.resolve(specifier)).href)

const { CORE_RPC_PATH, CoreRpcs, isEnded, plan, pluginRpcPath, subjectKey, WORKSPACE_KIND } =
  await load(fromCore, "@daive/sdk/contracts")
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

const protocolAt = (path) =>
  RpcClient.layerProtocolSocket().pipe(
    Layer.provide(
      NodeSocket.layerWebSocket(`${url.replace(/^http/, "ws")}${path}`, {
        headers: { origin, authorization: `Bearer ${token}` },
      }),
    ),
    Layer.provide(RpcSerialization.layerJson),
  )
const clientAt = (path, group) =>
  Effect.gen(function* () {
    return yield* RpcClient.make(group).pipe(Effect.provide(yield* Layer.build(protocolAt(path))))
  })

/** Calls `--call`'s RPC as the plugin's own page does, on the plugin's own path. */
const callPlugin = ([id, module, group, rpc]) =>
  Effect.gen(function* () {
    const held = yield* Effect.promise(() => import(pathToFileURL(resolve(module)).href))
    const client = yield* clientAt(pluginRpcPath(id), held[group])
    return yield* client[rpc](payload === undefined ? undefined : JSON.parse(payload))
  })

/** The first answer of `stream` that `keep` keeps. */
const firstKept = (stream, keep) => stream.pipe(Stream.filter(keep), Stream.runHead)

/**
 * Launches the action `key` (`<kind>:<name>`) as I would from its dialog, on the sandbox's first
 * workspace, and follows its run until it ended: what `--launch` answers.
 */
const launch = (client, key) =>
  Effect.gen(function* () {
    const listed = (it) => it.launchables.some((one) => subjectKey(one.subject) === key)
    // A plugin lists what its seed wrote once it read it: a little after the server answers.
    const snapshot = Option.flatten(
      yield* firstKept(client.WatchCatalog(), listed).pipe(Effect.timeoutOption("30 seconds")),
    ).pipe(Option.getOrNull)
    const launchable = snapshot?.launchables.find((one) => subjectKey(one.subject) === key)
    if (snapshot === null || launchable === undefined) {
      const now = Option.getOrNull(yield* client.WatchCatalog().pipe(Stream.runHead))
      const kind = key.slice(0, key.indexOf(":") + 1)
      const offered = (now?.launchables ?? [])
        .map((one) => subjectKey(one.subject))
        .filter((one) => one.startsWith(kind))
      return yield* Effect.fail(
        new Error(
          `the catalog offers no ${key} after 30 s (of its kind: ${offered.join(", ") || "none"})`,
        ),
      )
    }
    const subject = launchable.subject
    const declared = launchable.outputs.map(({ name }) => name)
    const workspaces = Option.getOrElse(
      yield* firstKept(client.WatchWorkspaces(), (all) => all.length > 0),
      () => [],
    )
    const [workspace] = workspaces
    if (workspace === undefined)
      return yield* Effect.fail(new Error("the sandbox has no workspace"))
    const found = yield* client.ListTargets({ refs: [{ kind: WORKSPACE_KIND, id: workspace.id }] })
    const planned = plan({
      launchable,
      targets: found.flatMap((it) => (it._tag === "Found" ? [it.snapshot] : [])),
      kinds: snapshot.targetKinds,
      workspaces,
      reads: {},
      choices: { inputs: {}, workspace: null },
    })
    if (planned.request === null) {
      return yield* Effect.fail(
        new Error(`${key} cannot launch on ${workspace.id}: ${JSON.stringify(planned.needs)}`),
      )
    }
    const { run } = yield* client.Launch({ request: planned.request })
    const ended = Option.getOrNull(
      yield* firstKept(client.WatchRun({ id: run.id }), (it) => isEnded(it.status)),
    )
    // The log so far comes first, as one chunk: it is all there once the run ended.
    const log = yield* client.WatchRunLog({ id: run.id, from: 0 }).pipe(
      Stream.runHead,
      Effect.map((chunk) => Option.getOrNull(chunk)?.text ?? ""),
      Effect.timeout("5 seconds"),
      Effect.orElseSucceed(() => ""),
    )
    return {
      subject,
      status: ended?.status ?? null,
      outputs: ended?.outputs ?? {},
      declared,
      error: ended?.error ?? null,
      log,
    }
  })

const program = Effect.gen(function* () {
  const client = yield* clientAt(CORE_RPC_PATH, CoreRpcs)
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
  const launched = launchKey === null ? undefined : yield* launch(client, launchKey)
  const called = call === null ? undefined : yield* callPlugin(call)
  return {
    plugins,
    stores,
    declared,
    catalog,
    ...(launched === undefined ? {} : { launched }),
    ...(called === undefined ? {} : { called }),
  }
}).pipe(Effect.scoped, Effect.timeout(launchKey === null ? "30 seconds" : "150 seconds"))

Effect.runPromise(program).then(
  (answer) => {
    // Once it is written whole: on a pipe, an exit cuts what is over its 64 KB.
    process.stdout.write(`${JSON.stringify(answer)}\n`, () => process.exit(0))
  },
  (error) => {
    console.error(String(error))
    process.exit(1)
  },
)
