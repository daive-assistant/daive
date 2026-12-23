import { mkdir, readFile, stat, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { textKeyOf, until } from "@daive/sandbox/testing"
import { PluginContext } from "@daive/sdk/server"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import { Effect } from "effect"
import { makeWatches, WATCHES_FOLDER } from "../src/server/application/Watches.ts"
import { temporaryHome, watchOf } from "./home.ts"

/** The channels I follow, in a data folder of their own. */
const setup = Effect.gen(function* () {
  const dataDirectory = yield* temporaryHome
  const make = makeWatches.pipe(
    Effect.provideService(PluginContext, {
      dataDirectory,
    } as unknown as PluginContext["Service"]),
    Effect.provide(NodeServices.layer),
  )
  const file = (name: string) => join(dataDirectory, WATCHES_FOLDER, name)
  return { make, file }
})

describe("the channels I follow", () => {
  it.live("are one file each, that no one else reads, changed one at a time", () =>
    Effect.gen(function* () {
      const { make, file } = yield* setup
      const watches = yield* make
      assert.strictEqual(watches.now().watches.size, 0)
      yield* watches.save(watchOf("C0INCIDENTS"))
      const modeOf = (path: string) =>
        Effect.promise(() => stat(path).then((one) => one.mode & 0o777))
      assert.strictEqual(yield* modeOf(file("C0INCIDENTS.json")), 0o600)
      assert.strictEqual(yield* modeOf(file("")), 0o700)

      yield* Effect.forEach(
        [1, 2, 3, 4],
        () => watches.update("C0INCIDENTS", (held) => ({ ...held, perDay: held.perDay + 1 })),
        { concurrency: "unbounded" },
      )
      assert.strictEqual(watches.now().watches.get("C0INCIDENTS")?.perDay, 44)
      assert.strictEqual(yield* modeOf(file("C0INCIDENTS.json")), 0o600)
      assert.isNull(yield* watches.update("C0BACKEND", (held) => held))

      // Another Daive on the same folder finds them.
      assert.deepStrictEqual([...(yield* make).now().watches.keys()], ["C0INCIDENTS"])
      yield* watches.remove("C0INCIDENTS")
      yield* watches.remove("C0INCIDENTS")
      assert.strictEqual(watches.now().watches.size, 0)
    }).pipe(Effect.scoped),
  )

  it.live("leave a file that does not read as it is, and say why", () =>
    Effect.gen(function* () {
      const { make, file } = yield* setup
      const broken = JSON.stringify({ ...watchOf("C0BACKEND"), quietMs: 1 })
      yield* Effect.promise(async () => {
        await mkdir(file(""), { recursive: true })
        await writeFile(file("C0BACKEND.json"), broken)
        await writeFile(file("C0OTHER.json"), JSON.stringify(watchOf("C0INCIDENTS")))
        await writeFile(file("D0ANA.json"), JSON.stringify(watchOf("D0ANA")))
      })
      const watches = yield* make
      const list = yield* until(watches.changes, () => true)
      assert.strictEqual(list.watches.size, 0)
      assert.deepStrictEqual(
        list.unreadable.map((one) => [one.id, one.kind]),
        [
          ["C0BACKEND", "shape"],
          ["D0ANA", "shape"],
          ["C0OTHER", "shape"],
        ],
      )
      const refused = yield* Effect.flip(watches.save(watchOf("C0BACKEND")))
      assert.strictEqual(textKeyOf(refused.message), "slack.watch.unreadable")
      yield* Effect.flip(watches.save(watchOf("C0OTHER")))
      yield* Effect.flip(watches.remove("C0BACKEND"))
      assert.strictEqual(
        yield* Effect.promise(() => readFile(file("C0BACKEND.json"), "utf8")),
        broken,
      )
    }).pipe(Effect.scoped),
  )
})
