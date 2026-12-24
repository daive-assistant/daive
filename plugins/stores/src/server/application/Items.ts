import {
  ANY_KIND,
  type FieldType,
  type Issue,
  identityText,
  isListType,
  issueOf,
  newDraftId,
  type RecordType,
  type Refused,
  readTargets,
  type Value,
} from "@daive/sdk/contracts"
import { Catalog, Events, PluginContext, PluginFiles } from "@daive/sdk/server"
import {
  Clock,
  Context,
  Effect,
  FileSystem,
  Layer,
  Path,
  Random,
  Semaphore,
  Stream,
  SubscriptionRef,
} from "effect"
import { StoresMessages } from "../../messages.ts"
import {
  changed,
  ITEM_VERSION,
  type Item,
  ItemFile,
  itemIssues,
  type Values,
} from "../../shared/items.ts"
import { StoresPlugin } from "../../shared/plugin.ts"
import { type ItemsPage, type ItemsQuery, MOST_ITEMS } from "../../shared/query.ts"
import { fieldLabel, isStoreName } from "../../shared/store.ts"
import { type ItemIndex, indexItems, runQuery } from "../domain/query.ts"
import { type OpenStore, openOf, refused, Stores } from "./Stores.ts"

const t = StoresMessages.text

/** Whose hand writes, and whether it read text anyone may have written. */
export interface Hand {
  readonly by: "me" | "claude" | "script"
  readonly outside?: boolean
}

/** A write that fits the schema: the fields given, read, and all the item would hold. */
export interface Prepared {
  readonly store: OpenStore
  /** The item it changes; `null` for a new one. */
  readonly before: Item | null
  readonly given: Values
  readonly values: Values
}

type Held = ReadonlyMap<string, Item>
type AllHeld = ReadonlyMap<string, Held>

const FOLDER = "items"
const NOTHING: ReadonlyMap<string, Item> = new Map()

const fileOf = (store: string, id: string): string => `${FOLDER}/${store}/${id}.json`

const SPEC = {
  schema: ItemFile,
  version: ITEM_VERSION,
  empty: { version: ITEM_VERSION, item: null },
  mode: 0o600,
} as const

/** The type `value` is read as: a filter gives one value of a list, or several of what holds one. */
const readAs = (type: FieldType, value: Value): FieldType =>
  isListType(type)
    ? Array.isArray(value)
      ? type
      : type.list
    : Array.isArray(value)
      ? { list: type }
      : type

/**
 * The items of my stores, one JSON file each in the plugin's data (`items/<store>/<id>.json`), on
 * this machine alone: read once, when their store is first there, then held in memory with its
 * indexes. A store whose file goes (a branch without it) keeps its items, and finds them again with it; only
 * my removal of the store deletes them.
 */
export class Items extends Context.Service<
  Items,
  {
    /** Every item by store then id, at once, then on every change; a store not read yet is not there. */
    readonly changes: Stream.Stream<AllHeld>
    readonly find: (store: string, query: ItemsQuery) => Effect.Effect<ItemsPage, Refused>
    readonly watch: (store: string, query: ItemsQuery) => Stream.Stream<ItemsPage, Refused>
    readonly get: (store: string, id: string) => Effect.Effect<Item, Refused>
    /** `values` with each target or item written as a text read as it: a reference, a key, a label. */
    readonly settled: (type: RecordType, values: Values) => Effect.Effect<Values, Refused>
    /** What a write would do, checked and not done: what a card shows before it asks. */
    readonly prepare: (
      store: string,
      values: Values,
      id?: string,
    ) => Effect.Effect<Prepared, Refused>
    readonly add: (store: string, values: Values, hand: Hand) => Effect.Effect<Item, Refused>
    /** Changes the fields given. `base`: refused when the item changed since. */
    readonly update: (
      input: {
        readonly store: string
        readonly id: string
        readonly values: Values
        readonly base?: number
      },
      hand: Hand,
    ) => Effect.Effect<Item, Refused>
    readonly remove: (
      store: string,
      ids: ReadonlyArray<string>,
      hand: Hand,
    ) => Effect.Effect<void, Refused>
    /** Deletes every item of a store I removed: it is there no more, so nothing tells of each. */
    readonly clear: (store: string) => Effect.Effect<void>
  }
>()("@daive/plugin-stores/Items") {
  static readonly layer = Layer.effect(
    Items,
    Effect.gen(function* () {
      const stores = yield* Stores
      const catalog = yield* Catalog
      const events = yield* Events
      const files = yield* PluginFiles
      const fs = yield* FileSystem.FileSystem
      const path = yield* Path.Path
      const root = path.join((yield* PluginContext).dataDirectory, FOLDER)
      const lock = yield* Semaphore.make(1)

      const listing = (folder: string) =>
        fs.readDirectory(folder).pipe(Effect.orElseSucceed((): ReadonlyArray<string> => []))
      const readItem = (store: string, name: string) =>
        files.file(fileOf(store, name.slice(0, -".json".length)), SPEC).pipe(
          Effect.flatMap((file) => file.read),
          Effect.map(({ item }) => (item === null ? [] : [item])),
          // Written by a later version: left as it is, and out of the list.
          Effect.catch((cause) =>
            Effect.as(Effect.logWarning(`An item of ${store} was not read.`, cause), []),
          ),
        )
      const readStore = (store: string) =>
        Effect.gen(function* () {
          const names = (yield* listing(path.join(root, store))).filter(
            (one) => one.endsWith(".json") && !one.startsWith("."),
          )
          const read = yield* Effect.forEach(names, (name) => readItem(store, name), {
            concurrency: 16,
          })
          return new Map(read.flat().map((item) => [item.id, item]))
        })
      const state = yield* SubscriptionRef.make<AllHeld>(new Map())
      const reading = yield* Semaphore.make(1)
      /** Every item held, those of `store` read. */
      const ready = (store: string) =>
        reading.withPermits(1)(
          Effect.gen(function* () {
            const now = yield* SubscriptionRef.get(state)
            if (now.has(store)) return now
            const read = yield* readStore(store)
            return yield* SubscriptionRef.updateAndGet(state, (all) =>
              new Map(all).set(store, read),
            )
          }),
        )
      yield* stores.changes.pipe(
        Stream.runForEach((all) =>
          Effect.forEach(
            all.filter((one) => isStoreName(one.name)),
            (one) => ready(one.name),
          ),
        ),
        Effect.forkScoped,
      )

      const heldOf = (all: AllHeld, store: string): Held => all.get(store) ?? NOTHING
      const put = (store: string, change: (items: Map<string, Item>) => void) =>
        SubscriptionRef.update(state, (all) => {
          const next = new Map(heldOf(all, store))
          change(next)
          return new Map(all).set(store, next)
        })

      // The indexes of each store, kept until its items, its schema or what it indexes change.
      const indexes = new Map<
        string,
        { readonly items: Held; readonly key: string; readonly index: ItemIndex }
      >()
      const indexOf = ({ name, document, type }: OpenStore, items: Held): ItemIndex => {
        const key = JSON.stringify([document.indexes, type])
        const kept = indexes.get(name)
        if (kept !== undefined && kept.items === items && kept.key === key) return kept.index
        const index = indexItems(items, type, document)
        indexes.set(name, { items, key, index })
        return index
      }

      const read = (store: OpenStore, query: ItemsQuery) =>
        Effect.gen(function* () {
          const items = heldOf(yield* ready(store.name), store.name)
          const index = indexOf(store, items)
          const unknown = query.filters.find((one) => !index.fields.has(one.field))
          if (unknown !== undefined) {
            return yield* refused(t("refused.filter", { field: unknown.field }))
          }
          const bounded = {
            ...query,
            offset: Math.max(0, query.offset),
            limit: Math.min(MOST_ITEMS, Math.max(1, query.limit)),
          }
          return runQuery(items, index, bounded, store.document.list?.sort)
        })

      /** The item of `store` whose key is `key`, beside the item `but`. */
      const keyed = ({ type, keyField }: OpenStore, items: Held, key: string, but?: string) => {
        if (keyField === null) return undefined
        const field = type.record[keyField]
        for (const item of items.values()) {
          if (item.id !== but && identityText(item.values[keyField], field) === key) return item
        }
        return undefined
      }

      /** The item `id` of `store`; the key its schema says names it too. */
      const get = (all: AllHeld, store: string, id: string) =>
        Effect.gen(function* () {
          const held = heldOf(all, store)
          const found = held.get(id)
          if (found !== undefined) return found
          const open = (yield* stores.now).find((one) => one.name === store)
          const opened = open === undefined ? null : openOf(open)
          const called = opened === null ? undefined : keyed(opened, held, id)
          return called ?? (yield* refused(t("refused.itemUnknown", { id })))
        })

      /** Refused when another item of `store` has the key `values` gives. */
      const checkKey = (store: OpenStore, values: Values, but?: string) =>
        Effect.gen(function* () {
          const { keyField, type } = store
          if (keyField === null) return
          const key = identityText(values[keyField], type.record[keyField])
          if (key === null) return
          const items = heldOf(yield* ready(store.name), store.name)
          if (keyed(store, items, key, but) === undefined) return
          const message = t("refused.key", { field: fieldLabel(type, keyField), key })
          return yield* refused(message, [issueOf(message, keyField)])
        })
      const settled = Effect.fn("stores.Items.settled")(function* (
        type: RecordType,
        values: Values,
      ) {
        const next: Record<string, Value> = { ...values }
        for (const [field, value] of Object.entries(values)) {
          const held = type.record[field]
          if (held === undefined) continue
          const read = yield* readTargets(readAs(held, value), value, (text, kind) =>
            text.trim() === ""
              ? Effect.succeed([])
              : Effect.map(catalog.parse(text, kind), (all) => {
                  // A text that names several says none of them.
                  const found = all.filter(({ ref }) => kind === ANY_KIND || ref.kind === kind)
                  return found.length === 1 ? found : []
                }),
          )
          const unknown = read.unknown.find((one) => one.text.trim() !== "")
          if (unknown !== undefined) {
            const message = t("refused.target", { text: unknown.text.slice(0, 80) })
            const at = unknown.at === "" ? field : `${field}.${unknown.at}`
            return yield* refused(message, [issueOf(message, at)])
          }
          next[field] = read.value
        }
        return next
      })

      const prepare = Effect.fn("stores.Items.prepare")(function* (
        name: string,
        values: Values,
        id?: string,
      ) {
        const store = yield* stores.open(name)
        const before = id === undefined ? null : yield* get(yield* ready(name), name, id)
        const given = yield* settled(store.type, values)
        const next = changed(before?.values ?? {}, given)
        const unknown = Object.keys(given)
          .filter((field) => !Object.hasOwn(store.type.record, field))
          .map((field): Issue => issueOf(t("issue.field", { field }), field))
        const issues = [...unknown, ...itemIssues(store.type, next)]
        if (issues.length > 0) return yield* refused(t("refused.item"), issues)
        yield* checkKey(store, next, before?.id)
        return { store, before, given, values: next } satisfies Prepared
      })

      const write = (store: string, item: Item) =>
        Effect.gen(function* () {
          const file = yield* files.file(fileOf(store, item.id), SPEC).pipe(Effect.orDie)
          yield* file.write({ version: ITEM_VERSION, item })
          yield* put(store, (items) => items.set(item.id, item))
        })

      const { itemAdded, itemChanged, itemRemoved } = StoresPlugin.events
      const tell = (
        event: typeof itemAdded | typeof itemChanged | typeof itemRemoved,
        store: string,
        item: string,
        { by }: Hand,
      ) =>
        events.dispatch(event, { data: { store, item, by } }).pipe(
          Effect.catch((cause) => Effect.logWarning("An event of a store was not kept.", cause)),
          Effect.asVoid,
        )
      const marked = (outside: boolean | undefined) =>
        outside === true ? { outside: true as const } : {}

      return Items.of({
        changes: SubscriptionRef.changes(state),
        find: Effect.fn("stores.Items.find")(function* (store: string, query: ItemsQuery) {
          return yield* read(yield* stores.open(store), query)
        }),
        watch: (store, query) =>
          Stream.zipLatest(stores.changes, SubscriptionRef.changes(state)).pipe(
            Stream.mapEffect(() => Effect.flatMap(stores.open(store), (open) => read(open, query))),
            Stream.changesWith((a, b) => JSON.stringify(a) === JSON.stringify(b)),
          ),
        get: Effect.fn("stores.Items.get")(function* (store: string, id: string) {
          return yield* get(yield* ready(store), store, id)
        }),
        settled,
        prepare,
        add: Effect.fn("stores.Items.add")(function* (store: string, given: Values, hand: Hand) {
          const { store: open, values } = yield* prepare(store, given)
          const at = yield* Clock.currentTimeMillis
          const item: Item = {
            id: newDraftId(at, yield* Random.next),
            createdAt: at,
            updatedAt: at,
            values,
            ...marked(hand.outside),
          }
          yield* ready(store)
          // Checked again where nothing else is written: another add may have taken the key.
          yield* lock.withPermits(1)(Effect.andThen(checkKey(open, values), write(store, item)))
          yield* tell(itemAdded, store, item.id, hand)
          return item
        }),
        update: Effect.fn("stores.Items.update")(function* ({ store, id, values, base }, hand) {
          const item = yield* lock.withPermits(1)(
            Effect.gen(function* () {
              const before = yield* get(yield* ready(store), store, id)
              if (base !== undefined && before.updatedAt !== base) {
                return yield* refused(t("refused.itemChanged"))
              }
              const prepared = yield* prepare(store, values, before.id)
              const after: Item = {
                ...before,
                // Always another moment: it is what a change made meanwhile is told by.
                updatedAt: Math.max(yield* Clock.currentTimeMillis, before.updatedAt + 1),
                values: prepared.values,
                ...marked(hand.outside),
              }
              yield* write(store, after)
              return after
            }),
          )
          yield* tell(itemChanged, store, item.id, hand)
          return item
        }),
        remove: Effect.fn("stores.Items.remove")(function* (store, ids, hand) {
          const gone = yield* lock.withPermits(1)(
            Effect.gen(function* () {
              const all = yield* ready(store)
              const found = yield* Effect.forEach(ids, (id) =>
                get(all, store, id).pipe(
                  Effect.map((item) => [item.id]),
                  Effect.orElseSucceed((): ReadonlyArray<string> => []),
                ),
              )
              const there = [...new Set(found.flat())]
              if (there.length === 0) {
                return yield* refused(t("refused.itemUnknown", { id: ids.join(", ") }))
              }
              yield* Effect.forEach(there, (id) => files.remove(fileOf(store, id)))
              yield* put(store, (items) => {
                for (const id of there) items.delete(id)
              })
              return there
            }),
          )
          yield* Effect.forEach(gone, (id) => tell(itemRemoved, store, id, hand))
        }),
        clear: Effect.fn("stores.Items.clear")(function* (store: string) {
          yield* lock.withPermits(1)(
            Effect.gen(function* () {
              const held = heldOf(yield* ready(store), store)
              yield* Effect.forEach([...held.keys()], (id) => files.remove(fileOf(store, id)))
              yield* fs
                .remove(path.join(root, store), { recursive: true })
                .pipe(Effect.catch(() => Effect.void))
              indexes.delete(store)
              yield* SubscriptionRef.update(state, (all) => {
                const next = new Map(all)
                next.delete(store)
                return next
              })
            }),
          )
        }),
      })
    }),
  )
}
