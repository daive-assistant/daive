import { readOrders } from "./fromPipe.ts"
import { KeeperCore, keeperCode, serveKeeper, storageIn } from "./index.ts"
import type { KeeperOrders } from "./orders.ts"

/**
 * The keeper: the one process that holds my secrets. The `daive` command starts it with
 * `--disable-sigusr1`, so that nothing opens its debugger while it runs, and hands it its orders
 * over a pipe. It writes nothing but its vault, and says on its standard output that it listens.
 */

const orders = (await readOrders()) as KeeperOrders
const core = new KeeperCore({
  storage: storageIn(orders.home),
  code: keeperCode(orders.bridges),
  page: () => `http://127.0.0.1:${orders.port}`,
})
await core.start()
const server = await serveKeeper({ core, port: orders.port, key: orders.key })

const stop = () => {
  core.lock()
  void server.close().then(() => process.exit(0))
}
process.on("SIGTERM", stop)
process.on("SIGINT", stop)
// The command that started it is gone, however it went: nobody could lock the vault any more.
process.stdin.on("end", stop)
process.stdin.on("error", stop)
process.stdin.resume()

process.stdout.write("ready\n")
