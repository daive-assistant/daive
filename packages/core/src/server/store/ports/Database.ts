import { Context } from "effect"

/** What a statement binds: SQLite's own values. */
export type SqlValue = string | number | bigint | null | Uint8Array

/** A row as SQLite gives it: columns by name. */
export type SqlRow = Readonly<Record<string, unknown>>

/**
 * One SQLite database, synchronous: a call blocks the server's thread for as long as SQLite
 * works, so every caller keeps its statements small (an index, a write batched in one
 * transaction). A failure of SQLite throws: inside an `Effect.sync` it is a defect, a bug of the
 * statement, never a state the person can fix.
 */
export interface Database {
  /** Every row `sql` gives. */
  readonly all: <R extends SqlRow = SqlRow>(
    sql: string,
    params?: ReadonlyArray<SqlValue>,
  ) => ReadonlyArray<R>
  /** The first row, or `undefined`. */
  readonly get: <R extends SqlRow = SqlRow>(
    sql: string,
    params?: ReadonlyArray<SqlValue>,
  ) => R | undefined
  /** Runs a statement that returns nothing: how many rows it changed. */
  readonly run: (sql: string, params?: ReadonlyArray<SqlValue>) => { readonly changes: number }
  /** Runs several statements, none bound. */
  readonly exec: (sql: string) => void
  /**
   * Runs `body` in one transaction: all its writes, or none when it throws. Synchronous, so that
   * nothing else of the server runs between its statements; nested, it is a savepoint.
   */
  readonly transaction: <A>(body: () => A) => A
}

/**
 * The port to the file the store keeps its rows in: one database for every plugin's store, with
 * the store's tables in place. It is a cache: whoever opens it may hand over an empty one.
 */
export class StoreDatabase extends Context.Service<
  StoreDatabase,
  { readonly database: Database }
>()("@daive/core/server/store/StoreDatabase") {}
