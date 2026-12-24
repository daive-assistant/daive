import {
  checkedType,
  type Issue,
  issueOf,
  type NamedSchema,
  namedSchemasOf,
  type RecordType,
  Refused,
  type Text,
} from "@daive/sdk/contracts"
import {
  type AuthoredFileRefused,
  type AuthoredFolder,
  Catalog,
  makeAuthoredFiles,
} from "@daive/sdk/server"
import { Context, Effect, Layer, Semaphore, Stream, SubscriptionRef } from "effect"
import { StoresMessages } from "../../messages.ts"
import type { StoreEntry } from "../../shared/rpcs.ts"
import {
  calledBy,
  isStoreName,
  itemSchemasOf,
  itemTypeOf,
  STORE_VERSION,
  StoreDocument,
  storeIssues,
} from "../../shared/store.ts"

const t = StoresMessages.text

export const refused = (message: Text, issues?: ReadonlyArray<Issue>) =>
  new Refused({ message, ...(issues === undefined ? {} : { issues }) })

/** A store as its file and its schema are now. */
export interface StoreNow extends Omit<StoreEntry, "count"> {
  /** The schema of an item as it is now; `null` when it is not there or is no object. */
  readonly shape: Shape | null
}

/** A store whose items can be read and written. */
export interface OpenStore {
  readonly name: string
  readonly document: StoreDocument
  readonly type: RecordType
  /** The field of its schema that is the key of an item, its own in the store; `null` without one. */
  readonly keyField: string | null
}

/** `store` when it opens. */
export const openOf = ({ name, document, shape }: StoreNow): OpenStore | null =>
  document === null || shape === null
    ? null
    : {
        name,
        document: calledBy(document, shape),
        type: shape.type,
        keyField: shape.keyField ?? null,
      }

/** A schema a store can be made of, with the fields that are its key and its label. */
type Shape = Pick<NamedSchema, "keyField" | "labelField"> & { readonly type: RecordType }
type Shapes = ReadonlyMap<string, Shape>

const storesOf = (folder: AuthoredFolder<StoreDocument>, shapes: Shapes): ReadonlyArray<StoreNow> =>
  [
    ...folder.files.map(({ id, file, value, digest }): StoreNow => {
      const shape = shapes.get(value.schema) ?? null
      const named = isStoreName(id) ? [] : [issueOf(t("issue.name"), "name")]
      return {
        name: id,
        file,
        document: value,
        digest,
        // A name that is not one is the kind of nothing: its file is to be renamed first.
        shape: named.length > 0 ? null : shape,
        issues: [...named, ...storeIssues(value, shape?.type ?? null)],
      }
    }),
    ...folder.unreadable.map(
      ({ id, file, reason }): StoreNow => ({
        name: id,
        file,
        document: null,
        digest: "",
        shape: null,
        issues: [issueOf(t("issue.unreadable", { reason }))],
      }),
    ),
  ].toSorted((a, b) => a.name.localeCompare(b.name))

/**
 * My stores, one JSON file each in the plugin's authored folder (`<project>/stores/<name>.json`, in
 * git): the file is the truth, read again when it changes, never written over when it does not
 * read. The shape of the items is that of the schema it names, as it is now.
 */
export class Stores extends Context.Service<
  Stores,
  {
    readonly folder: string
    /** At once, then on every change of a file or of a schema. */
    readonly changes: Stream.Stream<ReadonlyArray<StoreNow>>
    readonly now: Effect.Effect<ReadonlyArray<StoreNow>>
    readonly get: (name: string) => Effect.Effect<StoreNow, Refused>
    /** The store `name`, refused when it does not open. */
    readonly open: (name: string) => Effect.Effect<OpenStore, Refused>
    readonly save: (input: {
      readonly name: string
      readonly document: StoreDocument
      readonly base: string | null
    }) => Effect.Effect<void, Refused>
    readonly remove: (name: string, base: string) => Effect.Effect<void, Refused>
  }
>()("@daive/plugin-stores/Stores") {
  static readonly layer = Layer.effect(
    Stores,
    Effect.gen(function* () {
      const catalog = yield* Catalog
      const authored = yield* makeAuthoredFiles({ schema: StoreDocument, version: STORE_VERSION })
      // The digest is compared and the file written under one lock: two saves never both pass.
      const lock = yield* Semaphore.make(1)
      const state = yield* SubscriptionRef.make<{
        readonly shapes: Shapes
        readonly stores: ReadonlyArray<StoreNow>
      } | null>(null)

      const shapes = catalog.changes.pipe(
        Stream.map((snapshot) =>
          itemSchemasOf(namedSchemasOf(snapshot)).flatMap(
            ({ name, type, keyField, labelField }) => {
              const shape = itemTypeOf(checkedType(type))
              return shape === null
                ? []
                : [
                    [
                      name,
                      {
                        type: shape,
                        ...(keyField === undefined ? {} : { keyField }),
                        ...(labelField === undefined ? {} : { labelField }),
                      },
                    ] as const,
                  ]
            },
          ),
        ),
        Stream.changesWith((a, b) => JSON.stringify(a) === JSON.stringify(b)),
        Stream.map((all): Shapes => new Map(all)),
      )
      yield* Stream.zipLatest(authored.changes, shapes).pipe(
        Stream.runForEach(([folder, known]) =>
          SubscriptionRef.set(state, { shapes: known, stores: storesOf(folder, known) }),
        ),
        Effect.forkScoped,
      )
      const known = SubscriptionRef.changes(state).pipe(
        Stream.filter((one): one is NonNullable<typeof one> => one !== null),
      )
      const shapesNow = Effect.flatMap(Stream.runHead(known), (found) =>
        found._tag === "Some"
          ? Effect.succeed(found.value.shapes)
          : Effect.die("The schemas are not followed any more"),
      )
      /** The stores as the disk says them now. */
      const now = Effect.gen(function* () {
        return storesOf(yield* authored.current, yield* shapesNow)
      })

      const find = (all: ReadonlyArray<StoreNow>, name: string) => {
        const found = all.find((one) => one.name === name)
        return found === undefined
          ? Effect.fail(refused(t("refused.unknown", { name })))
          : Effect.succeed(found)
      }
      const get = Effect.fn("stores.Stores.get")(function* (name: string) {
        return yield* find(yield* now, name)
      })
      const written = <A>(effect: Effect.Effect<A, AuthoredFileRefused>) =>
        effect.pipe(
          Effect.mapError(({ detail }) => refused(t("refused.write", { reason: detail }))),
        )

      return Stores.of({
        folder: authored.folder,
        changes: known.pipe(
          Stream.map((one) => one.stores),
          Stream.changesWith((a, b) => JSON.stringify(a) === JSON.stringify(b)),
        ),
        now,
        get,
        open: Effect.fn("stores.Stores.open")(function* (name: string) {
          const store = yield* get(name)
          return openOf(store) ?? (yield* refused(t("refused.closed", { name }), store.issues))
        }),
        save: Effect.fn("stores.Stores.save")(function* ({
          name,
          document,
          base,
        }: {
          readonly name: string
          readonly document: StoreDocument
          readonly base: string | null
        }) {
          yield* lock.withPermits(1)(
            Effect.gen(function* () {
              if (!isStoreName(name)) {
                return yield* refused(t("issue.name"), [issueOf(t("issue.name"), "name")])
              }
              const type = (yield* shapesNow).get(document.schema)?.type ?? null
              const issues = storeIssues(document, type)
              if (issues.length > 0) return yield* refused(t("refused.issues"), issues)
              const all = yield* now
              if (base === null) {
                if (all.some((one) => one.name === name)) {
                  const message = t("refused.taken", { name })
                  return yield* refused(message, [issueOf(message, "name")])
                }
              } else if ((yield* find(all, name)).digest !== base) {
                return yield* refused(t("refused.changed"))
              }
              yield* written(authored.write(name, document))
            }),
          )
        }),
        remove: Effect.fn("stores.Stores.remove")(function* (name: string, base: string) {
          yield* lock.withPermits(1)(
            Effect.gen(function* () {
              const found = yield* find(yield* now, name)
              if (found.digest !== base) return yield* refused(t("refused.changed"))
              yield* written(authored.remove(name))
            }),
          )
        }),
      })
    }),
  )
}
