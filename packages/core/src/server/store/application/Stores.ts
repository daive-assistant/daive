import { createHash } from "node:crypto"
import {
  dataSourceId,
  issueOf,
  Refused,
  type StoreInfo,
  StoreMessages,
  Text,
} from "@daive/sdk/contracts"
import { STORE_FIELD_PATTERN, STORE_NAME_PATTERN, type StoreSpec } from "@daive/sdk/plugin"
import type { Batch, KindChanges, Row, RowId, RowRef, SourceFailed } from "@daive/sdk/server"
import {
  Clock,
  Context,
  Effect,
  Layer,
  Option,
  PubSub,
  Schema,
  type Scope,
  Stream,
  SubscriptionRef,
} from "effect"
import { Redactor } from "../../platform/index.ts"
import {
  type HeldRow,
  type Holding,
  idOf,
  planWrite,
  rowOf,
  scrubbedValue,
  stableJson,
  type WriteStep,
} from "../domain/rows.ts"
import {
  type ChannelSchema,
  checkStore,
  EMPTY_SCHEMA,
  fingerprintTextOf,
  type KindSchema,
  type SourceSchema,
  type StoreSchema,
} from "../domain/schema.ts"
import {
  countStatement,
  dropIndexStatement,
  indexPrefixOf,
  indexStatements,
  type Queried,
  type RowQuery,
  rowsStatement,
  SQL,
} from "../domain/sql.ts"
import { StoreDatabase } from "../ports/Database.ts"

/** How long the rows of a kind must stay as they are before `watch` gives them again. */
export const WATCH_SETTLE_MS = 300

/** Where an instance of a data source stands in the store. */
export interface InstanceState {
  /**
   * No read of it has been written since it was opened with these parameters, or since its store
   * was emptied: what its next read finds is where things stand, not news.
   */
  readonly first: boolean
  /** When its last read was written. */
  readonly readAt: number | null
  readonly failingSince: number | null
  /** Why its last read failed, when it did. */
  readonly message: Text | null
  /**
   * How many rows of its source's first kind it holds (what the source is about: merge requests,
   * not the projects and people they name); those their owners bring are not counted.
   */
  readonly rows: number
}

/** A batch once written: what it changed for the instance that read it. */
export interface Written {
  /** `InstanceState.first` before the write. */
  readonly first: boolean
  /** By kind: every kind of the source and those they own. */
  readonly kinds: Readonly<Record<string, KindChanges>>
  /** How many rows of its source's first kind the instance holds now (`InstanceState.rows`). */
  readonly rows: number
}

interface EntityColumns {
  readonly [column: string]: unknown
  readonly id: string
  readonly data: string
  readonly fetched_at: number
  readonly changed_at: number
}

interface InstanceColumns {
  readonly [column: string]: unknown
  readonly params: string
  readonly read_at: number | null
  readonly failing_since: number | null
  readonly message: string | null
}

const heldOf = (columns: EntityColumns): HeldRow => ({
  id: columns.id,
  json: columns.data,
  fetchedAt: columns.fetched_at,
})

const decodeText = Schema.decodeUnknownOption(Text)

/** A sentence kept as JSON, read back; `null` when it is none any more. */
const textOf = (json: string | null): Text | null => {
  if (json === null) return null
  try {
    return Option.getOrNull(decodeText(JSON.parse(json)))
  } catch {
    return null
  }
}

/**
 * A bug of the plugin, in a sentence: thrown inside an `Effect.sync` it is a defect, which fails
 * what the plugin was doing (its load, a call, a read) with that sentence.
 */
const bug = (message: Text) => new Refused({ message })

/**
 * Every plugin's store, in one file: what each declared, the rows its data sources read, and what
 * its code reads back. It only keeps and gives: the cadence of the reads is `DataSources`'.
 *
 * It is a cache: a store whose declaration changed is emptied when it is declared, and whoever
 * reads it again starts from nothing. Every text of a row, of a value read on demand and of an
 * instance's parameters goes through the `Redactor` before it is kept.
 *
 * Each call does its statements in one go (SQLite is synchronous here), so two calls never see
 * each other half done.
 */
export class Stores extends Context.Service<
  Stores,
  {
    /**
     * Puts the store of the plugin `owner` in place, until the scope closes: refused, with every
     * reason, when its declaration is not one. Another declaration than the one its rows were
     * kept under empties it: rows, values read on demand, and where each instance stood.
     */
    readonly declare: (owner: string, spec: StoreSpec) => Effect.Effect<void, Refused, Scope.Scope>
    /** The stores declared now, by plugin, at once and then on every change. */
    readonly declared: Stream.Stream<ReadonlyMap<string, StoreSchema>>
    /** The store `owner` declares now, `undefined` when it declares none. */
    readonly schema: (owner: string) => Effect.Effect<StoreSchema | undefined>
    /** The data source `source` as `owner` declared it. One it did not declare dies. */
    readonly source: (owner: string, source: string) => Effect.Effect<SourceSchema>
    /** The channel `channel` as `owner` declared it. One it did not declare dies. */
    readonly channel: (owner: string, channel: string) => Effect.Effect<ChannelSchema>
    readonly get: (owner: string, kind: string, id: RowId) => Effect.Effect<Option.Option<Row>>
    readonly rows: (owner: string, query: RowQuery) => Effect.Effect<ReadonlyArray<Row>>
    readonly count: (owner: string, query: RowQuery) => Effect.Effect<number>
    /**
     * The rows now, then again each time a write added, changed or removed rows of the kind, once
     * it settled (`WATCH_SETTLE_MS`). A row that was only read again as it was gives nothing.
     */
    readonly watch: (owner: string, query: RowQuery) => Stream.Stream<ReadonlyArray<Row>>
    /** Says how the value `field` of a row of `kind` is read on demand, until the scope closes. */
    readonly lazyReader: (
      owner: string,
      kind: string,
      field: string,
      read: (row: Row) => Effect.Effect<unknown, SourceFailed>,
    ) => Effect.Effect<void, never, Scope.Scope>
    /**
     * The value `field` of the row `id`: read through its reader the first time, then kept until
     * the row changes or goes. None when the store does not hold the row.
     */
    readonly lazy: (
      owner: string,
      kind: string,
      id: RowId,
      field: string,
    ) => Effect.Effect<Option.Option<unknown>, SourceFailed>
    /**
     * Opens the instance `key` of `source` with `params`, or finds it as an earlier run left it.
     * With other parameters than it was kept with, it starts over: it holds nothing any more (the
     * rows no other instance holds go), and its next read is its first.
     */
    readonly open: (
      owner: string,
      source: string,
      key: string,
      params: unknown,
    ) => Effect.Effect<InstanceState>
    /** Closes the instance: it holds nothing any more, and the rows no other instance holds go. */
    readonly close: (owner: string, source: string, key: string) => Effect.Effect<void>
    /** Where the instance stands, `null` when it is not open. */
    readonly instance: (
      owner: string,
      source: string,
      key: string,
    ) => Effect.Effect<InstanceState | null>
    /** The keys of the instances of `source` the store keeps, opened in this run or an earlier one. */
    readonly instances: (owner: string, source: string) => Effect.Effect<ReadonlyArray<string>>
    /** The rows of `kind` the instance holds; for a kind that is owned, those its rows own. */
    readonly known: (
      owner: string,
      source: string,
      key: string,
      kind: string,
    ) => Effect.Effect<ReadonlyArray<Row>>
    /**
     * Whether the instance holds the row `id` of `kind` now; for an owned kind, through the row
     * that owns it. A kind `owner` did not declare dies.
     */
    readonly holds: (
      owner: string,
      source: string,
      key: string,
      kind: string,
      id: RowId,
    ) => Effect.Effect<boolean>
    /**
     * The row through which the instance holds the row `id` of `kind` now, of a kind its source
     * reads: itself, or the row that owns it for an owned kind; `null` when it does not hold it.
     * A kind `owner` did not declare dies.
     */
    readonly heldThrough: (
      owner: string,
      source: string,
      key: string,
      kind: string,
      id: RowId,
    ) => Effect.Effect<RowRef | null>
    /**
     * Writes what a read of the instance gave, all of it or nothing, and says what it changed.
     * None, and nothing written, when `current` says the read is no longer the instance's (it
     * was closed, opened again or emptied meanwhile). Refused when the batch is not one the
     * source may give: a bug of the plugin, said in a sentence.
     *
     * `rowsOnly`: the batch comes from a read of some rows (`DataSourceReader.readRows`), not of
     * the instance: when it was last read and whether it fails stay as they were.
     */
    readonly apply: (
      owner: string,
      source: string,
      key: string,
      batch: Batch,
      options?: { readonly current?: () => boolean; readonly rowsOnly?: boolean },
    ) => Effect.Effect<Option.Option<Written>, Refused>
    /** Keeps that the instance fails since `since`, and why. */
    readonly failed: (
      owner: string,
      source: string,
      key: string,
      since: number,
      message: Text,
    ) => Effect.Effect<void>
    /**
     * Empties the store of `owner`: its rows and values read on demand go, and each of its
     * instances starts over. Refused when the plugin declared no store.
     */
    readonly empty: (owner: string) => Effect.Effect<void, Refused>
    /** What each declared store holds now, by plugin. */
    readonly info: Effect.Effect<ReadonlyArray<StoreInfo>>
  }
>()("@daive/core/server/store/Stores") {
  static readonly layer = Layer.effect(
    Stores,
    Effect.gen(function* () {
      const { database } = yield* StoreDatabase
      const redactor = yield* Redactor
      const declared = yield* SubscriptionRef.make<ReadonlyMap<string, StoreSchema>>(new Map())
      const lazyReaders = new Map<string, (row: Row) => Effect.Effect<unknown, SourceFailed>>()
      /** The kinds of a store a write touched; `null` for all of them. */
      const touched = yield* PubSub.unbounded<{
        readonly owner: string
        readonly kinds: ReadonlySet<string> | null
      }>()
      const tell = (owner: string, kinds: ReadonlySet<string> | null) =>
        kinds !== null && kinds.size === 0
          ? Effect.void
          : Effect.asVoid(PubSub.publish(touched, { owner, kinds }))

      const schemaOf = (owner: string): StoreSchema =>
        SubscriptionRef.getUnsafe(declared).get(owner) ?? EMPTY_SCHEMA
      const kindOf = (owner: string, kind: string): KindSchema => {
        const found = schemaOf(owner).kinds.get(kind)
        if (found === undefined) throw bug(StoreMessages.text("undeclaredKind", { owner, kind }))
        return found
      }
      const sourceOf = (owner: string, source: string): SourceSchema => {
        const found = schemaOf(owner).sources.get(source)
        if (found === undefined) {
          throw bug(StoreMessages.text("undeclaredSource", { owner, source }))
        }
        return found
      }
      const channelOf = (owner: string, channel: string): ChannelSchema => {
        const found = schemaOf(owner).channels.get(channel)
        if (found === undefined) {
          throw bug(StoreMessages.text("undeclaredChannel", { owner, channel }))
        }
        return found
      }
      const lazyName = (owner: string, kind: string, field: string) =>
        `${owner}\u0000${kind}\u0000${field}`

      const select = <R extends Readonly<Record<string, unknown>>>(built: Queried) => {
        if (built._tag === "Refused") throw bug(built.problem)
        return { kind: built.kind, found: database.all<R>(built.sql, built.params) }
      }
      const rowsNow = (owner: string, query: RowQuery): ReadonlyArray<Row> => {
        const { kind, found } = select<EntityColumns>(rowsStatement(owner, schemaOf(owner), query))
        return found.map((columns) => rowOf(kind, heldOf(columns)))
      }

      /** The row and all it owns go, with their values read on demand. */
      const deleteRow = (owner: string, kind: string, id: string) => {
        database.run(SQL.deleteLazyOfOwned, [owner, kind, id])
        database.run(SQL.deleteOwned, [owner, kind, id])
        database.run(SQL.deleteLazyOf, [owner, kind, id])
        database.run(SQL.deleteEntity, [owner, kind, id])
      }

      /** The instance holds nothing any more; says whether rows went with it. */
      const dropHeld = (owner: string, source: string, key: string): boolean => {
        const alone = database.all<{ kind: string; id: string }>(SQL.heldAlone, [
          owner,
          source,
          key,
        ])
        for (const row of alone) deleteRow(owner, row.kind, row.id)
        const left = database.run(SQL.leaveAll, [owner, source, key])
        return left.changes > 0
      }

      /** How many rows of the first kind of its source the instance holds: what it is about. */
      const countOf = (owner: string, source: string, key: string): number => {
        const kind = schemaOf(owner).sources.get(source)?.kinds[0]
        if (kind === undefined) return 0
        return (
          database.get<{ total: number }>(SQL.memberCount, [owner, source, key, kind])?.total ?? 0
        )
      }

      const stateOf = (owner: string, source: string, key: string): InstanceState | null => {
        const held = database.get<InstanceColumns>(SQL.instance, [owner, source, key])
        if (held === undefined) return null
        return {
          first: held.read_at === null,
          readAt: held.read_at,
          failingSince: held.failing_since,
          message: textOf(held.message),
          rows: countOf(owner, source, key),
        }
      }

      const holdingOf = (owner: string, source: string, key: string): Holding => {
        const members = new Map<string, ReadonlySet<string>>()
        return {
          row: (kind, id) => {
            const held = database.get<EntityColumns>(SQL.entity, [owner, kind, id])
            return held === undefined ? undefined : heldOf(held)
          },
          members: (kind) => {
            const known = members.get(kind)
            if (known !== undefined) return known
            const found = new Set(
              database
                .all<{ id: string }>(SQL.members, [owner, source, key, kind])
                .map((row) => row.id),
            )
            members.set(kind, found)
            return found
          },
          owned: (parent, kind) =>
            database
              .all<EntityColumns>(SQL.owned, [owner, parent.kind, parent.id, kind])
              .map(heldOf),
          heldElsewhere: (kind, id) =>
            database.get(SQL.heldElsewhere, [owner, kind, id, source, key]) !== undefined,
        }
      }

      const write = (
        owner: string,
        source: string,
        key: string,
        step: WriteStep,
        now: number,
      ): void => {
        switch (step._tag) {
          case "Put":
            database.run(SQL.deleteLazyOf, [owner, step.row.kind, step.row.id])
            database.run(SQL.put, [
              owner,
              step.row.kind,
              step.row.id,
              step.json,
              step.owner?.kind ?? null,
              step.owner?.id ?? null,
              now,
              now,
            ])
            return
          case "Touch":
            database.run(SQL.touch, [now, owner, step.row.kind, step.row.id])
            return
          case "TouchOwned":
            database.run(SQL.touchOwned, [now, owner, step.owner.kind, step.owner.id])
            return
          case "Join":
            database.run(SQL.join, [owner, source, key, step.row.kind, step.row.id])
            return
          case "Leave":
            database.run(SQL.leave, [owner, source, key, step.row.kind, step.row.id])
            return
          case "Delete":
            deleteRow(owner, step.row.kind, step.row.id)
        }
      }

      const declare = Effect.fn("store.Stores.declare")(function* (owner: string, spec: StoreSpec) {
        if ((yield* SubscriptionRef.get(declared)).has(owner)) {
          return yield* Effect.die(new Error(`${owner} declares its store twice.`))
        }
        const checked = checkStore(spec, { name: STORE_NAME_PATTERN, field: STORE_FIELD_PATTERN })
        if (checked._tag === "Refused") {
          const [first = StoreMessages.text("declaration.unreadable")] = checked.problems
          return yield* new Refused({
            message: first,
            issues: checked.problems.map((problem) => issueOf(problem)),
          })
        }
        const { schema } = checked
        const fingerprint = createHash("sha256").update(fingerprintTextOf(spec)).digest("hex")
        const emptied = yield* Effect.sync(() =>
          database.transaction(() => {
            const kept = database.get<{ fingerprint: string }>(SQL.fingerprint, [owner])
            const same = kept?.fingerprint === fingerprint
            if (!same) {
              database.run(SQL.deleteEntities, [owner])
              database.run(SQL.deleteMemberships, [owner])
              database.run(SQL.deleteLazy, [owner])
              database.run(SQL.deleteInstances, [owner])
              const prefix = indexPrefixOf(owner)
              for (const { name } of database.all<{ name: string }>(SQL.indexNames)) {
                if (name.startsWith(prefix)) database.exec(dropIndexStatement(name))
              }
              database.run(SQL.setFingerprint, [owner, fingerprint])
            }
            for (const kind of schema.kinds.values()) {
              for (const statement of indexStatements(owner, kind)) database.exec(statement)
            }
            return !same && kept !== undefined
          }),
        )
        if (emptied) {
          yield* Effect.logInfo("A store's declaration changed: it is read again in full").pipe(
            Effect.annotateLogs({ store: owner }),
          )
        }
        yield* Effect.acquireRelease(
          SubscriptionRef.update(declared, (held) => new Map(held).set(owner, schema)),
          () =>
            SubscriptionRef.update(declared, (held) => {
              if (held.get(owner) !== schema) return held
              const next = new Map(held)
              next.delete(owner)
              return next
            }),
        )
      })

      const source = Effect.fn("store.Stores.source")(function* (owner: string, name: string) {
        return yield* Effect.sync(() => sourceOf(owner, name))
      })

      const channel = Effect.fn("store.Stores.channel")(function* (owner: string, name: string) {
        return yield* Effect.sync(() => channelOf(owner, name))
      })

      const get = Effect.fn("store.Stores.get")(function* (owner: string, kind: string, id: RowId) {
        return yield* Effect.sync(() => {
          const schema = kindOf(owner, kind)
          const held = database.get<EntityColumns>(SQL.entity, [owner, kind, String(id)])
          return held === undefined ? Option.none<Row>() : Option.some(rowOf(schema, heldOf(held)))
        })
      })

      const rows = Effect.fn("store.Stores.rows")(function* (owner: string, query: RowQuery) {
        return yield* Effect.sync(() => rowsNow(owner, query))
      })

      const count = Effect.fn("store.Stores.count")(function* (owner: string, query: RowQuery) {
        return yield* Effect.sync(() => {
          const { found } = select<{ total: number }>(countStatement(owner, schemaOf(owner), query))
          return found[0]?.total ?? 0
        })
      })

      const watch = (owner: string, query: RowQuery) =>
        Stream.unwrap(
          Effect.gen(function* () {
            // Listening before the first read: a write between the two is not missed.
            const writes = yield* PubSub.subscribe(touched)
            return Stream.concat(
              Stream.fromEffect(rows(owner, query)),
              Stream.fromSubscription(writes).pipe(
                Stream.filter(
                  (write) =>
                    write.owner === owner && (write.kinds === null || write.kinds.has(query.kind)),
                ),
                Stream.debounce(WATCH_SETTLE_MS),
                Stream.mapEffect(() => rows(owner, query)),
              ),
            )
          }),
        )

      const lazyReader = Effect.fn("store.Stores.lazyReader")(function* (
        owner: string,
        kind: string,
        field: string,
        read: (row: Row) => Effect.Effect<unknown, SourceFailed>,
      ) {
        const name = lazyName(owner, kind, field)
        yield* Effect.sync(() => {
          if (!kindOf(owner, kind).lazy.includes(field)) {
            throw bug(StoreMessages.text("undeclaredLazy", { owner, kind, field }))
          }
          if (lazyReaders.has(name)) {
            throw new Error(`${owner} gives the value ${field} of ${kind} two readers.`)
          }
          lazyReaders.set(name, read)
        })
        yield* Effect.addFinalizer(() =>
          Effect.sync(() => {
            if (lazyReaders.get(name) === read) lazyReaders.delete(name)
          }),
        )
      })

      const lazy = Effect.fn("store.Stores.lazy")(function* (
        owner: string,
        kind: string,
        id: RowId,
        field: string,
      ) {
        const text = String(id)
        const held = yield* Effect.sync(() => {
          const schema = kindOf(owner, kind)
          const read = lazyReaders.get(lazyName(owner, kind, field))
          if (!schema.lazy.includes(field) || read === undefined) {
            throw bug(StoreMessages.text("undeclaredLazy", { owner, kind, field }))
          }
          const entity = database.get<EntityColumns>(SQL.entity, [owner, kind, text])
          if (entity === undefined) return { _tag: "Missing" } as const
          const kept = database.get<{ data: string }>(SQL.lazy, [owner, kind, text, field])
          if (kept !== undefined) {
            return { _tag: "Kept", value: JSON.parse(kept.data) as unknown } as const
          }
          return {
            _tag: "Unread",
            read,
            row: rowOf(schema, heldOf(entity)),
            changedAt: entity.changed_at,
          } as const
        })
        if (held._tag === "Missing") return Option.none<unknown>()
        if (held._tag === "Kept") return Option.some(held.value)
        const value = yield* held.read(held.row)
        const scrub = yield* redactor.scrubber
        const now = yield* Clock.currentTimeMillis
        const json = JSON.stringify(scrubbedValue(scrub, value) ?? null)
        yield* Effect.sync(() => {
          const entity = database.get<EntityColumns>(SQL.entity, [owner, kind, text])
          // Kept for the row it was read for only: one that changed meanwhile reads it again.
          if (entity?.changed_at === held.changedAt) {
            database.run(SQL.putLazy, [owner, kind, text, field, json, now])
          }
        })
        return Option.some<unknown>(JSON.parse(json))
      })

      const open = Effect.fn("store.Stores.open")(function* (
        owner: string,
        name: string,
        key: string,
        params: unknown,
      ) {
        const scrub = yield* redactor.scrubber
        const opened = yield* Effect.sync(() => {
          sourceOf(owner, name)
          const json = stableJson(scrubbedValue(scrub, params))
          return database.transaction(() => {
            const held = database.get<InstanceColumns>(SQL.instance, [owner, name, key])
            const dropped = held !== undefined && held.params !== json && dropHeld(owner, name, key)
            if (held?.params !== json) database.run(SQL.openInstance, [owner, name, key, json])
            const state = stateOf(owner, name, key)
            if (state === null) throw new Error("An instance just opened is not kept.")
            return { state, dropped }
          })
        })
        if (opened.dropped) yield* tell(owner, null)
        return opened.state
      })

      const close = Effect.fn("store.Stores.close")(function* (
        owner: string,
        name: string,
        key: string,
      ) {
        const dropped = yield* Effect.sync(() =>
          database.transaction(() => {
            const held = dropHeld(owner, name, key)
            database.run(SQL.closeInstance, [owner, name, key])
            return held
          }),
        )
        if (dropped) yield* tell(owner, null)
      })

      const instance = Effect.fn("store.Stores.instance")(function* (
        owner: string,
        name: string,
        key: string,
      ) {
        return yield* Effect.sync(() => stateOf(owner, name, key))
      })

      const instances = Effect.fn("store.Stores.instances")(function* (
        owner: string,
        name: string,
      ) {
        return yield* Effect.sync(() =>
          database.all<{ key: string }>(SQL.instanceKeys, [owner, name]).map((row) => row.key),
        )
      })

      const known = Effect.fn("store.Stores.known")(function* (
        owner: string,
        name: string,
        key: string,
        kind: string,
      ) {
        return yield* Effect.sync(() => rowsNow(owner, { kind, source: { name, key } }))
      })

      const throughOf = (
        owner: string,
        name: string,
        key: string,
        kind: string,
        id: RowId,
      ): RowRef | null => {
        const schema = kindOf(owner, kind)
        if (schema.owner === null) {
          const held = database.get(SQL.member, [owner, name, key, kind, String(id)])
          return held === undefined ? null : { kind, id: idOf(schema, String(id)) }
        }
        const through = database.get<{ kind: string; id: string }>(SQL.ownedMember, [
          owner,
          kind,
          String(id),
          name,
          key,
        ])
        return through === undefined
          ? null
          : { kind: through.kind, id: idOf(kindOf(owner, through.kind), through.id) }
      }

      const holds = Effect.fn("store.Stores.holds")(function* (
        owner: string,
        name: string,
        key: string,
        kind: string,
        id: RowId,
      ) {
        return yield* Effect.sync(() => throughOf(owner, name, key, kind, id) !== null)
      })

      const heldThrough = Effect.fn("store.Stores.heldThrough")(function* (
        owner: string,
        name: string,
        key: string,
        kind: string,
        id: RowId,
      ) {
        return yield* Effect.sync(() => throughOf(owner, name, key, kind, id))
      })

      const apply = Effect.fn("store.Stores.apply")(function* (
        owner: string,
        name: string,
        key: string,
        batch: Batch,
        options?: { readonly current?: () => boolean; readonly rowsOnly?: boolean },
      ) {
        const scrub = yield* redactor.scrubber
        const now = yield* Clock.currentTimeMillis
        const outcome = yield* Effect.sync(() => {
          if (options?.current?.() === false) return { _tag: "Stale" } as const
          const schema = schemaOf(owner)
          const spec = sourceOf(owner, name)
          return database.transaction(() => {
            const held = database.get<InstanceColumns>(SQL.instance, [owner, name, key])
            if (held === undefined) {
              throw new Error(`${dataSourceId(owner, name, key)} is written to, and is not open.`)
            }
            const plan = planWrite({
              owner,
              source: spec,
              kinds: schema.kinds,
              holding: holdingOf(owner, name, key),
              batch,
              scrub,
              now,
            })
            if (plan._tag === "Refused") return plan
            for (const step of plan.steps) write(owner, name, key, step, now)
            if (options?.rowsOnly !== true) {
              database.run(SQL.instanceRead, [now, batch.full ? now : null, owner, name, key])
            }
            return {
              _tag: "Written",
              written: {
                first: held.read_at === null,
                kinds: plan.changes,
                rows: countOf(owner, name, key),
              } satisfies Written,
            } as const
          })
        })
        if (outcome._tag === "Stale") return Option.none<Written>()
        if (outcome._tag === "Refused") return yield* new Refused({ message: outcome.problem })
        yield* tell(
          owner,
          new Set(
            Object.entries(outcome.written.kinds).flatMap(([kind, changes]) =>
              changes.added.length + changes.changed.length + changes.gone.length > 0 ? [kind] : [],
            ),
          ),
        )
        return Option.some(outcome.written)
      })

      const failed = Effect.fn("store.Stores.failed")(function* (
        owner: string,
        name: string,
        key: string,
        since: number,
        message: Text,
      ) {
        yield* Effect.sync(() =>
          database.run(SQL.instanceFailed, [since, JSON.stringify(message), owner, name, key]),
        )
      })

      const empty = Effect.fn("store.Stores.empty")(function* (owner: string) {
        if (!(yield* SubscriptionRef.get(declared)).has(owner)) {
          return yield* new Refused({ message: StoreMessages.text("unknownStore", { owner }) })
        }
        yield* Effect.sync(() => {
          database.transaction(() => {
            database.run(SQL.deleteEntities, [owner])
            database.run(SQL.deleteMemberships, [owner])
            database.run(SQL.deleteLazy, [owner])
            database.run(SQL.restartInstances, [owner])
          })
          // The file gives back the room of what went; the log VACUUM wrote is then emptied too.
          database.exec("VACUUM")
          database.exec("PRAGMA wal_checkpoint(TRUNCATE)")
        })
        yield* tell(owner, null)
      })

      const info = Effect.sync(() =>
        [...SubscriptionRef.getUnsafe(declared)]
          .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
          .map(([owner, schema]): StoreInfo => {
            const held = new Map(
              database
                .all<{ kind: string; total: number }>(SQL.rowsByKind, [owner])
                .map((row) => [row.kind, row.total]),
            )
            const bytes = database.get<{ total: number }>(SQL.bytes, [owner, owner])
            return {
              owner,
              kinds: [...schema.kinds.keys()].map((kind) => ({ kind, rows: held.get(kind) ?? 0 })),
              bytes: bytes?.total ?? 0,
            }
          }),
      ).pipe(Effect.withSpan("store.Stores.info"))

      return Stores.of({
        declare,
        declared: SubscriptionRef.changes(declared),
        schema: Effect.fn("store.Stores.schema")((owner: string) =>
          Effect.map(SubscriptionRef.get(declared), (held) => held.get(owner)),
        ),
        source,
        channel,
        get,
        rows,
        count,
        watch,
        lazyReader,
        lazy,
        open,
        close,
        instance,
        instances,
        known,
        holds,
        heldThrough,
        apply,
        failed,
        empty,
        info,
      })
    }),
  )
}
