import { chmodSync, existsSync, rmSync } from "node:fs"
import { join } from "node:path"
import type { DatabaseSync, StatementSync } from "node:sqlite"
import { Effect, Layer, type Scope } from "effect"
import { Home } from "../../platform/index.ts"
import { LAYOUT, LAYOUT_VERSION } from "../domain/sql.ts"
import { type Database, type SqlRow, type SqlValue, StoreDatabase } from "../ports/Database.ts"

/** The folder of the home the store keeps its file in. */
export const STORE_FOLDER = "store"

/** The one file of every plugin's store. */
export const STORE_FILE = "store.db"

/** What the file may be read by: the person alone. A source may give back what is private. */
export const STORE_FILE_MODE = 0o600

type Sqlite = typeof import("node:sqlite")

const isSqliteWarning = (warning: string | Error, rest: ReadonlyArray<unknown>): boolean => {
  const text = typeof warning === "string" ? warning : warning.message
  const type =
    typeof rest[0] === "string"
      ? rest[0]
      : typeof warning === "string"
        ? (rest[0] as { readonly type?: string } | undefined)?.type
        : warning.name
  return type === "ExperimentalWarning" && text.includes("SQLite")
}

/**
 * `node:sqlite`, without the one warning Node prints when it is first loaded (it is still marked
 * experimental in Node 22): every other warning goes through as before.
 */
const loadSqlite: Effect.Effect<Sqlite> = Effect.promise(async () => {
  const emit = process.emitWarning
  process.emitWarning = ((warning: string | Error, ...rest: Array<unknown>) => {
    if (isSqliteWarning(warning, rest)) return
    return (emit as (...args: Array<unknown>) => void).call(process, warning, ...rest)
  }) as typeof process.emitWarning
  try {
    return await import("node:sqlite")
  } finally {
    process.emitWarning = emit
  }
})

/**
 * Nested transactions over `exec`: the outermost is a transaction, each inner one a savepoint.
 * Each level is decided by the depth at its entry, and given back whatever happens, so that a
 * `COMMIT` or a `RELEASE` that throws still rolls back that level and never the one above. The
 * error the body or its end threw is the one that is thrown; a rollback that fails too is not.
 */
export const transactionOver = (exec: (sql: string) => void) => {
  let depth = 0
  return <A>(body: () => A): A => {
    const level = depth
    const savepoint = `s${level}`
    exec(level === 0 ? "BEGIN" : `SAVEPOINT ${savepoint}`)
    depth = level + 1
    try {
      const result = body()
      exec(level === 0 ? "COMMIT" : `RELEASE ${savepoint}`)
      return result
    } catch (error) {
      try {
        exec(level === 0 ? "ROLLBACK" : `ROLLBACK TO ${savepoint}; RELEASE ${savepoint}`)
      } catch {
        // What failed first is what is said.
      }
      throw error
    } finally {
      depth = level
    }
  }
}

/** The `Database` over one open connection, its statements prepared once. */
const databaseOf = (db: DatabaseSync): Database => {
  const prepared = new Map<string, StatementSync>()
  const statement = (sql: string): StatementSync => {
    const known = prepared.get(sql)
    if (known !== undefined) return known
    const made = db.prepare(sql)
    prepared.set(sql, made)
    return made
  }
  const transaction = transactionOver((sql) => db.exec(sql))

  return {
    all: <R extends SqlRow>(sql: string, params: ReadonlyArray<SqlValue> = []) =>
      statement(sql).all(...params) as unknown as ReadonlyArray<R>,
    get: <R extends SqlRow>(sql: string, params: ReadonlyArray<SqlValue> = []) =>
      statement(sql).get(...params) as R | undefined,
    run: (sql, params = []) => ({ changes: Number(statement(sql).run(...params).changes) }),
    exec: (sql) => db.exec(sql),
    transaction,
  }
}

/** The file and what SQLite keeps beside it. */
const filesOf = (path: string): ReadonlyArray<string> => [path, `${path}-wal`, `${path}-shm`]

/** The version of the tables an open file holds; `null` when it is no database SQLite reads. */
const versionOf = (db: DatabaseSync): number | null => {
  try {
    const row = db.prepare("PRAGMA user_version").get() as
      | { readonly user_version?: unknown }
      | undefined
    return typeof row?.user_version === "number" ? row.user_version : null
  } catch {
    return null
  }
}

/**
 * The cache at `path`, closed with the scope: created with the tables of `layout` when missing,
 * and replaced by an empty one when it holds the tables of another `layoutVersion` or is no
 * database at all. Nothing in it is migrated: what it held is read again from the sources.
 * Readable by the person alone, write-ahead logged, one writer (the server that holds the home).
 */
export const openCache = (
  path: string,
  layoutVersion: number = LAYOUT_VERSION,
  layout: string = LAYOUT,
): Effect.Effect<Database, never, Scope.Scope> =>
  Effect.gen(function* () {
    const sqlite = yield* loadSqlite
    const db = yield* Effect.acquireRelease(
      Effect.sync(() => {
        const existed = existsSync(path)
        let opened = new sqlite.DatabaseSync(path)
        let fresh = !existed
        if (existed && versionOf(opened) !== layoutVersion) {
          opened.close()
          for (const file of filesOf(path)) rmSync(file, { force: true })
          opened = new sqlite.DatabaseSync(path)
          fresh = true
        }
        chmodSync(path, STORE_FILE_MODE)
        opened.exec("PRAGMA journal_mode = WAL")
        opened.exec("PRAGMA synchronous = NORMAL")
        opened.exec("PRAGMA busy_timeout = 5000")
        if (fresh) {
          // All of it or none: a file left without its version is replaced the next time.
          opened.exec(`BEGIN;${layout};PRAGMA user_version = ${Math.trunc(layoutVersion)};COMMIT`)
        }
        return opened
      }),
      (opened) => Effect.sync(() => opened.close()),
    )
    return databaseOf(db)
  })

/**
 * The store's file, `store/store.db` of the home, through `node:sqlite`: the one place of the
 * server that opens a database.
 */
export const NodeSqlite: Layer.Layer<StoreDatabase, never, Home> = Layer.effect(
  StoreDatabase,
  Effect.gen(function* () {
    const home = yield* Home
    const folder = yield* home.folder(STORE_FOLDER)
    const database = yield* openCache(join(folder, STORE_FILE))
    return StoreDatabase.of({ database })
  }),
)
