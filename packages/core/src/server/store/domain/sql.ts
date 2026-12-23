import { StoreMessages, type Text } from "@daive/sdk/contracts"
import type { RowId } from "./rows.ts"
import type { KindSchema, StoreSchema } from "./schema.ts"

/**
 * The SQL of the store, pure. Its tables are generic, shared by every plugin's store and told
 * apart by the column `store` (the plugin's id); a row's data is one JSON column. Names (a store,
 * a kind, a field) come only from a checked declaration and are written into the statements;
 * values are always bound.
 */

/** Raised when the tables change: a file of another version is replaced, never migrated. */
export const LAYOUT_VERSION = 1

/** The tables of a new file. */
export const LAYOUT = `
CREATE TABLE stores (store TEXT PRIMARY KEY, fingerprint TEXT NOT NULL) WITHOUT ROWID;
CREATE TABLE entities (store TEXT NOT NULL, kind TEXT NOT NULL, id TEXT NOT NULL, data TEXT NOT NULL,
  owner_kind TEXT, owner_id TEXT, fetched_at INTEGER NOT NULL, changed_at INTEGER NOT NULL,
  PRIMARY KEY (store, kind, id)) WITHOUT ROWID;
CREATE INDEX entities_owner ON entities(store, owner_kind, owner_id);
CREATE TABLE memberships (store TEXT NOT NULL, source TEXT NOT NULL, key TEXT NOT NULL,
  kind TEXT NOT NULL, id TEXT NOT NULL,
  PRIMARY KEY (store, source, key, kind, id)) WITHOUT ROWID;
CREATE INDEX memberships_entity ON memberships(store, kind, id);
CREATE TABLE sources (store TEXT NOT NULL, source TEXT NOT NULL, key TEXT NOT NULL, params TEXT NOT NULL,
  read_at INTEGER, full_read_at INTEGER, failing_since INTEGER, message TEXT,
  PRIMARY KEY (store, source, key)) WITHOUT ROWID;
CREATE TABLE lazy (store TEXT NOT NULL, kind TEXT NOT NULL, id TEXT NOT NULL, field TEXT NOT NULL,
  data TEXT NOT NULL, fetched_at INTEGER NOT NULL,
  PRIMARY KEY (store, kind, id, field)) WITHOUT ROWID;
`

/** What a statement binds. */
export type SqlParam = string | number | null

export interface Statement {
  readonly sql: string
  readonly params: ReadonlyArray<SqlParam>
}

/** A name as the declarations allow them (a plugin's id, a kind, a field): nothing to escape. */
const NAME = /^[A-Za-z][A-Za-z0-9_-]{0,63}$/

/** `name` as a text of SQL. A name no declaration allows is a bug of the core: it throws. */
const quoted = (name: string): string => {
  if (!NAME.test(name)) throw new Error(`"${name}" cannot be written into a statement.`)
  return `'${name}'`
}

/** The JSON path of a field of a row's data. */
const pathOf = (field: string): string => {
  if (!NAME.test(field)) throw new Error(`"${field}" cannot be written into a statement.`)
  return `'$.${field}'`
}

/** What starts the name of every index of the store `store`: `/` is in no id, kind or field. */
export const indexPrefixOf = (store: string): string => `ix/${store}/`

/** The name of the index of the field `field` of the kind `kind` of the store `store`. */
export const indexNameOf = (store: string, kind: string, field: string): string =>
  `${indexPrefixOf(store)}${kind}/${field}`

/**
 * The indexes a kind declares: one partial index per indexed field that holds one value (a
 * scalar or a reference), on that value in the row's data, for the rows of that kind of that
 * store alone. An index on a list of texts is declared and served without one.
 */
export const indexStatements = (store: string, kind: KindSchema): ReadonlyArray<string> =>
  kind.indexes
    .filter((field) => kind.fields[field] !== "string[]" && kind.fields[field] !== undefined)
    .map(
      (field) =>
        `CREATE INDEX IF NOT EXISTS "${indexNameOf(store, kind.name, field)}" ON entities(json_extract(data, ${pathOf(field)})) WHERE store = ${quoted(store)} AND kind = ${quoted(kind.name)}`,
    )

/** The statement that drops the index `name`, one of those `indexNameOf` names. */
export const dropIndexStatement = (name: string): string => {
  if (!/^ix\/[A-Za-z0-9_/-]+$/.test(name)) {
    throw new Error(`"${name}" is not an index of a store.`)
  }
  return `DROP INDEX IF EXISTS "${name}"`
}

/**
 * Which rows of a kind: the shape of the SDK's `RowQuery`, and two things it has not: a source
 * with no `key` (the rows any of its instances holds), and `limit`.
 */
export interface RowQuery {
  readonly kind: string
  readonly source?: { readonly name: string; readonly key?: string }
  readonly where?: Readonly<Record<string, string | number | boolean>>
  readonly owner?: { readonly kind: string; readonly id: RowId }
  /** At most that many rows, the first by id (compared as text). A count leaves it out. */
  readonly limit?: number
}

type Shaped =
  | {
      readonly _tag: "Shaped"
      readonly kind: KindSchema
      readonly where: string
      readonly params: ReadonlyArray<SqlParam>
    }
  | { readonly _tag: "Refused"; readonly problem: Text }

/**
 * The `WHERE` of a query. The store and the kind are written as texts, not bound, so that SQLite
 * sees a kind's partial indexes apply; an indexed field is compared as its index reads it.
 */
const shapeOf = (store: string, schema: StoreSchema, query: RowQuery): Shaped => {
  const kind = schema.kinds.get(query.kind)
  if (kind === undefined) {
    return {
      _tag: "Refused",
      problem: StoreMessages.text("undeclaredKind", { owner: store, kind: query.kind }),
    }
  }
  const where: Array<string> = [`store = ${quoted(store)}`, `kind = ${quoted(kind.name)}`]
  const params: Array<SqlParam> = []
  if (query.source !== undefined) {
    // A row a kind owns is held by the instances that hold its owner.
    const [heldKind, heldId] =
      kind.owner === null
        ? ["entities.kind", "entities.id"]
        : ["entities.owner_kind", "entities.owner_id"]
    where.push(
      `EXISTS (SELECT 1 FROM memberships AS held WHERE held.store = entities.store AND held.source = ?${query.source.key === undefined ? "" : " AND held.key = ?"} AND held.kind = ${heldKind} AND held.id = ${heldId})`,
    )
    params.push(query.source.name)
    if (query.source.key !== undefined) params.push(query.source.key)
  }
  if (query.owner !== undefined) {
    where.push("owner_kind = ?", "owner_id = ?")
    params.push(query.owner.kind, String(query.owner.id))
  }
  for (const [field, value] of Object.entries(query.where ?? {})) {
    const type = kind.fields[field]
    if (type === undefined || !Object.hasOwn(kind.fields, field)) {
      return {
        _tag: "Refused",
        problem: StoreMessages.text("undeclaredField", { owner: store, kind: kind.name, field }),
      }
    }
    if (type === "string[]") {
      where.push(
        `EXISTS (SELECT 1 FROM json_each(entities.data, ${pathOf(field)}) AS one WHERE one.value = ?)`,
      )
      params.push(typeof value === "boolean" ? Number(value) : value)
      continue
    }
    where.push(`json_extract(data, ${pathOf(field)}) = ?`)
    if (typeof type === "object") {
      // A reference holds the id as the kind it names declares its ids.
      const text = String(value)
      params.push(schema.kinds.get(type.ref)?.id === "number" ? Number(text) : text)
    } else {
      // JSON's booleans read as 1 and 0.
      params.push(typeof value === "boolean" ? Number(value) : value)
    }
  }
  return { _tag: "Shaped", kind, where: where.join(" AND "), params }
}

export type Queried =
  | ({ readonly _tag: "Statement"; readonly kind: KindSchema } & Statement)
  | { readonly _tag: "Refused"; readonly problem: Text }

const statementOf = (
  select: string,
  store: string,
  schema: StoreSchema,
  query: RowQuery,
): Queried => {
  const shaped = shapeOf(store, schema, query)
  if (shaped._tag === "Refused") return shaped
  return {
    _tag: "Statement",
    kind: shaped.kind,
    sql: `SELECT ${select} FROM entities WHERE ${shaped.where}`,
    params: shaped.params,
  }
}

/** The rows of `query` (`id`, `data`, `fetched_at`), or why the query names what is not declared. */
export const rowsStatement = (store: string, schema: StoreSchema, query: RowQuery): Queried => {
  const built = statementOf("id, data, fetched_at", store, schema, query)
  if (built._tag === "Refused" || query.limit === undefined) return built
  return {
    ...built,
    sql: `${built.sql} ORDER BY id LIMIT ?`,
    params: [...built.params, query.limit],
  }
}

/** How many rows `query` gives (`total`). */
export const countStatement = (store: string, schema: StoreSchema, query: RowQuery): Queried =>
  statementOf("count(*) AS total", store, schema, query)

/** The fixed statements; each binds in the order of its `?`. */
export const SQL = {
  fingerprint: "SELECT fingerprint FROM stores WHERE store = ?",
  setFingerprint:
    "INSERT INTO stores (store, fingerprint) VALUES (?, ?) ON CONFLICT(store) DO UPDATE SET fingerprint = excluded.fingerprint",
  indexNames: "SELECT name FROM sqlite_master WHERE type = 'index' AND name LIKE 'ix/%'",

  entity:
    "SELECT id, data, fetched_at, changed_at FROM entities WHERE store = ? AND kind = ? AND id = ?",
  owned:
    "SELECT id, data, fetched_at FROM entities WHERE store = ? AND owner_kind = ? AND owner_id = ? AND kind = ?",
  put: `INSERT INTO entities (store, kind, id, data, owner_kind, owner_id, fetched_at, changed_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(store, kind, id) DO UPDATE SET data = excluded.data, owner_kind = excluded.owner_kind,
      owner_id = excluded.owner_id, fetched_at = excluded.fetched_at, changed_at = excluded.changed_at`,
  touch: "UPDATE entities SET fetched_at = ? WHERE store = ? AND kind = ? AND id = ?",
  touchOwned:
    "UPDATE entities SET fetched_at = ? WHERE store = ? AND owner_kind = ? AND owner_id = ?",
  deleteEntity: "DELETE FROM entities WHERE store = ? AND kind = ? AND id = ?",
  deleteOwned: "DELETE FROM entities WHERE store = ? AND owner_kind = ? AND owner_id = ?",
  deleteEntities: "DELETE FROM entities WHERE store = ?",
  rowsByKind: "SELECT kind, count(*) AS total FROM entities WHERE store = ? GROUP BY kind",
  bytes: `SELECT
    (SELECT coalesce(sum(length(CAST(data AS BLOB))), 0) FROM entities WHERE store = ?) +
    (SELECT coalesce(sum(length(CAST(data AS BLOB))), 0) FROM lazy WHERE store = ?) AS total`,

  members: "SELECT id FROM memberships WHERE store = ? AND source = ? AND key = ? AND kind = ?",
  /** Whether an instance holds a row of a kind it reads at the top of a batch. */
  member:
    "SELECT 1 AS held FROM memberships WHERE store = ? AND source = ? AND key = ? AND kind = ? AND id = ? LIMIT 1",
  /** The row through which an instance holds a row of an owned kind: the one that owns it. */
  ownedMember: `SELECT held.kind AS kind, held.id AS id FROM entities AS owned JOIN memberships AS held
      ON held.store = owned.store AND held.kind = owned.owner_kind AND held.id = owned.owner_id
    WHERE owned.store = ? AND owned.kind = ? AND owned.id = ? AND held.source = ? AND held.key = ?
    LIMIT 1`,
  memberCount:
    "SELECT count(*) AS total FROM memberships WHERE store = ? AND source = ? AND key = ? AND kind = ?",
  heldElsewhere:
    "SELECT 1 AS held FROM memberships WHERE store = ? AND kind = ? AND id = ? AND NOT (source = ? AND key = ?) LIMIT 1",
  join: "INSERT OR IGNORE INTO memberships (store, source, key, kind, id) VALUES (?, ?, ?, ?, ?)",
  leave:
    "DELETE FROM memberships WHERE store = ? AND source = ? AND key = ? AND kind = ? AND id = ?",
  /** The rows an instance holds alone: what goes with it. */
  heldAlone: `SELECT mine.kind AS kind, mine.id AS id FROM memberships AS mine
    WHERE mine.store = ? AND mine.source = ? AND mine.key = ?
      AND NOT EXISTS (SELECT 1 FROM memberships AS other
        WHERE other.store = mine.store AND other.kind = mine.kind AND other.id = mine.id
          AND NOT (other.source = mine.source AND other.key = mine.key))`,
  leaveAll: "DELETE FROM memberships WHERE store = ? AND source = ? AND key = ?",
  deleteMemberships: "DELETE FROM memberships WHERE store = ?",

  instance:
    "SELECT params, read_at, failing_since, message FROM sources WHERE store = ? AND source = ? AND key = ?",
  instanceKeys: "SELECT key FROM sources WHERE store = ? AND source = ?",
  openInstance: `INSERT INTO sources (store, source, key, params) VALUES (?, ?, ?, ?)
    ON CONFLICT(store, source, key) DO UPDATE SET params = excluded.params, read_at = NULL,
      full_read_at = NULL, failing_since = NULL, message = NULL`,
  instanceRead: `UPDATE sources SET read_at = ?, full_read_at = coalesce(?, full_read_at),
    failing_since = NULL, message = NULL WHERE store = ? AND source = ? AND key = ?`,
  instanceFailed:
    "UPDATE sources SET failing_since = ?, message = ? WHERE store = ? AND source = ? AND key = ?",
  closeInstance: "DELETE FROM sources WHERE store = ? AND source = ? AND key = ?",
  /** Every instance of a store starts over: its next read is its first. */
  restartInstances:
    "UPDATE sources SET read_at = NULL, full_read_at = NULL, failing_since = NULL, message = NULL WHERE store = ?",
  deleteInstances: "DELETE FROM sources WHERE store = ?",

  lazy: "SELECT data FROM lazy WHERE store = ? AND kind = ? AND id = ? AND field = ?",
  putLazy: `INSERT INTO lazy (store, kind, id, field, data, fetched_at) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(store, kind, id, field) DO UPDATE SET data = excluded.data, fetched_at = excluded.fetched_at`,
  deleteLazyOf: "DELETE FROM lazy WHERE store = ? AND kind = ? AND id = ?",
  deleteLazyOfOwned: `DELETE FROM lazy WHERE store = ? AND EXISTS (SELECT 1 FROM entities AS owned
    WHERE owned.store = lazy.store AND owned.kind = lazy.kind AND owned.id = lazy.id
      AND owned.owner_kind = ? AND owned.owner_id = ?)`,
  deleteLazy: "DELETE FROM lazy WHERE store = ?",
} as const
