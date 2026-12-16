import { statSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import { Effect, FileSystem, Layer } from "effect"
import { Home } from "../../../src/server/platform/index.ts"
import { transactionOver } from "../../../src/server/store/adapters/NodeSqlite.ts"
import {
  LAYOUT_VERSION,
  NodeSqlite,
  openCache,
  STORE_FILE,
  STORE_FILE_MODE,
  STORE_FOLDER,
  StoreDatabase,
} from "../../../src/server/store/index.ts"

const databaseAt = (directory: string) =>
  NodeSqlite.pipe(Layer.provideMerge(Home.layerAt(directory)))

const temporary = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem
  return yield* fs.makeTempDirectoryScoped({ prefix: "daive-store-" })
})

const NOTES = "CREATE TABLE notes (id TEXT PRIMARY KEY, text TEXT)"

describe("NodeSqlite", () => {
  it.live(
    "opens the store's file for the person alone, with its tables, and keeps what is written",
    () =>
      Effect.gen(function* () {
        const directory = yield* temporary
        yield* Effect.gen(function* () {
          const { database } = yield* StoreDatabase
          database.run("INSERT INTO stores (store, fingerprint) VALUES (?, ?)", ["acme", "f1"])
        }).pipe(Effect.provide(databaseAt(directory)), Effect.scoped)

        const file = join(directory, STORE_FOLDER, STORE_FILE)
        assert.strictEqual(statSync(file).mode & 0o777, STORE_FILE_MODE)

        const again = yield* Effect.gen(function* () {
          const { database } = yield* StoreDatabase
          return {
            stores: database.all<{ store: string; fingerprint: string }>("SELECT * FROM stores"),
            version: database.get<{ user_version: number }>("PRAGMA user_version"),
            tables: database
              .all<{ name: string }>(
                "SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name",
              )
              .map((row) => row.name),
          }
        }).pipe(Effect.provide(databaseAt(directory)), Effect.scoped)
        assert.deepStrictEqual(
          again.stores.map((row) => ({ ...row })),
          [{ store: "acme", fingerprint: "f1" }],
        )
        assert.strictEqual(again.version?.user_version, LAYOUT_VERSION)
        assert.deepStrictEqual(again.tables, [
          "entities",
          "lazy",
          "memberships",
          "sources",
          "stores",
        ])
      }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )

  it.live("narrows a file that was readable by others", () =>
    Effect.gen(function* () {
      const directory = yield* temporary
      const file = join(directory, "store.db")
      yield* Effect.scoped(openCache(file, 1, NOTES))
      const fs = yield* FileSystem.FileSystem
      yield* fs.chmod(file, 0o644)
      yield* Effect.scoped(openCache(file, 1, NOTES))
      assert.strictEqual(statSync(file).mode & 0o777, STORE_FILE_MODE)
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )

  it.live("replaces a file whose tables are of another version, and one that is no database", () =>
    Effect.gen(function* () {
      const directory = yield* temporary
      const file = join(directory, "store.db")
      const notes = (version: number) =>
        Effect.scoped(
          Effect.map(openCache(file, version, NOTES), (database) => {
            const held = database.all<{ id: string }>("SELECT id FROM notes").map((row) => row.id)
            database.run("INSERT OR IGNORE INTO notes VALUES (?, ?)", [`v${version}`, "kept"])
            return held
          }),
        )
      assert.deepStrictEqual(yield* notes(1), [])
      assert.deepStrictEqual(yield* notes(1), ["v1"])
      // Another version: nothing is migrated, the file starts empty.
      assert.deepStrictEqual(yield* notes(2), [])
      assert.deepStrictEqual(yield* notes(2), ["v2"])

      writeFileSync(file, "not a database, whatever wrote it")
      assert.deepStrictEqual(yield* notes(2), [])
      assert.strictEqual(statSync(file).mode & 0o777, STORE_FILE_MODE)
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )

  it.live("rolls a transaction back when its body throws, a nested one to its savepoint", () =>
    Effect.gen(function* () {
      const directory = yield* temporary
      const database = yield* openCache(
        join(directory, "store.db"),
        1,
        "CREATE TABLE t (n INTEGER)",
      )
      assert.throws(() =>
        database.transaction(() => {
          database.run("INSERT INTO t VALUES (1)")
          throw new Error("no")
        }),
      )
      database.transaction(() => {
        database.run("INSERT INTO t VALUES (2)")
        assert.throws(() =>
          database.transaction(() => {
            database.run("INSERT INTO t VALUES (3)")
            throw new Error("no")
          }),
        )
      })
      assert.deepStrictEqual(
        database.all<{ n: number }>("SELECT n FROM t").map((row) => row.n),
        [2],
      )
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )

  it("rolls back the level whose end failed, says that failure, and starts the next one afresh", () => {
    const said: Array<string> = []
    let failing: string | null = "COMMIT"
    const transaction = transactionOver((sql) => {
      said.push(sql)
      if (sql !== failing) return
      failing = null
      throw new Error(`${sql} failed`)
    })

    assert.throws(() => transaction(() => 1), "COMMIT failed")
    assert.strictEqual(
      transaction(() => 2),
      2,
    )
    assert.deepStrictEqual(said.splice(0), ["BEGIN", "COMMIT", "ROLLBACK", "BEGIN", "COMMIT"])

    // A savepoint whose release failed is rolled back alone: the transaction above goes on.
    const outer = transaction(() => {
      transaction(() => 3)
      failing = "RELEASE s1"
      assert.throws(() => transaction(() => 4), "RELEASE s1 failed")
      return transaction(() => 5)
    })
    assert.strictEqual(outer, 5)
    assert.deepStrictEqual(said, [
      "BEGIN",
      "SAVEPOINT s1",
      "RELEASE s1",
      "SAVEPOINT s1",
      "RELEASE s1",
      "ROLLBACK TO s1; RELEASE s1",
      "SAVEPOINT s1",
      "RELEASE s1",
      "COMMIT",
    ])
  })

  it("says what the body threw, even when the rollback fails too", () => {
    const transaction = transactionOver((sql) => {
      if (sql === "ROLLBACK") throw new Error("rollback failed")
    })
    assert.throws(
      () =>
        transaction(() => {
          throw new Error("the body failed")
        }),
      "the body failed",
    )
  })

  it.live("reads a row's JSON, and serves a field through its expression index", () =>
    Effect.gen(function* () {
      const directory = yield* temporary
      yield* Effect.gen(function* () {
        const { database } = yield* StoreDatabase
        database.exec(
          `CREATE INDEX "ix/acme/note/state" ON entities(json_extract(data, '$.state')) WHERE store = 'acme' AND kind = 'note'`,
        )
        database.run(
          "INSERT INTO entities (store, kind, id, data, fetched_at, changed_at) VALUES (?, ?, ?, ?, 1, 1)",
          ["acme", "note", "1", JSON.stringify({ state: "open", labels: ["a", "b"] })],
        )
        const sql = `SELECT id FROM entities WHERE store = 'acme' AND kind = 'note' AND json_extract(data, '$.state') = ?`
        assert.deepStrictEqual(
          database.all<{ id: string }>(sql, ["open"]).map((row) => row.id),
          ["1"],
        )
        const plan = database
          .all<{ detail: string }>(`EXPLAIN QUERY PLAN ${sql}`, ["open"])
          .map((row) => row.detail)
          .join("\n")
        assert.include(plan, "ix/acme/note/state")
      }).pipe(Effect.provide(databaseAt(directory)))
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )
})
