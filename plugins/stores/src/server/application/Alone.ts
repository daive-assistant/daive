import { AUTO, askOrAuto, fingerprint, literal, type PermissionHolder } from "@daive/sdk/contracts"
import { type FileSpec, Permissions, PluginFiles } from "@daive/sdk/server"
import { Context, Effect, Layer, Schema, Stream, SubscriptionRef } from "effect"
import { StoresMessages } from "../../messages.ts"
import { titleOf } from "../../shared/store.ts"
import { storeRoute } from "../domain/routes.ts"
import { openOf, Stores } from "./Stores.ts"

const t = StoresMessages.text

/** What Claude does to the items of a store. */
const GESTURES = ["add", "update", "remove"] as const
export type Gesture = (typeof GESTURES)[number]

const AloneFile = Schema.Struct({
  version: Schema.Literal(1),
  /** By store: what Claude does to its items without asking me. */
  stores: Schema.Record(Schema.String, Schema.Array(Schema.Literals(GESTURES))),
})
type AloneFile = typeof AloneFile.Type

const ALONE_SPEC: FileSpec<AloneFile, typeof AloneFile.Encoded> = {
  schema: AloneFile,
  version: 1,
  empty: { version: 1, stores: {} },
  mode: 0o600,
}

const allowedIn = ({ stores }: AloneFile, store: string): ReadonlyArray<Gesture> =>
  Object.hasOwn(stores, store) ? (stores[store] ?? []) : []

/**
 * What I let Claude do to each of my stores without asking me: on this machine alone, never in the
 * store's file, which a `git pull` may bring. Only Settings › Permissions sets one.
 */
export class Alone extends Context.Service<
  Alone,
  {
    readonly allows: (store: string, gesture: Gesture) => Effect.Effect<boolean>
    /** It asks me for everything again: I deleted the store, and one may take its name. */
    readonly forget: (store: string) => Effect.Effect<void>
  }
>()("@daive/plugin-stores/Alone") {
  static readonly layer = Layer.effect(
    Alone,
    Effect.gen(function* () {
      const stores = yield* Stores
      const file = yield* (yield* PluginFiles).file("alone.json", ALONE_SPEC)
      const held = yield* SubscriptionRef.make(yield* file.read)
      const keep = (store: string, gestures: ReadonlyArray<Gesture>) =>
        SubscriptionRef.updateEffect(held, (now) => {
          const { [store]: _, ...others } = now.stores
          const next: AloneFile = {
            version: 1,
            stores: gestures.length === 0 ? others : { ...others, [store]: gestures },
          }
          return Effect.as(file.write(next), next)
        })

      yield* (yield* Permissions).register({
        name: "stores",
        label: t("permissions.label"),
        help: t("permissions.help"),
        holders: Stream.zipLatestWith(
          stores.changes,
          SubscriptionRef.changes(held),
          (all, alone): ReadonlyArray<PermissionHolder> =>
            all.flatMap((one) => {
              const store = openOf(one)
              if (store === null) return []
              const { name, document } = store
              const allowed = allowedIn(alone, name)
              return [
                {
                  id: name,
                  label: literal(titleOf(name, document)),
                  route: storeRoute(name),
                  digest: fingerprint([...allowed]),
                  permissions: GESTURES.map((gesture) =>
                    askOrAuto({
                      id: gesture,
                      label: t(`permissions.${gesture}`),
                      auto: allowed.includes(gesture),
                    }),
                  ),
                },
              ]
            }),
        ),
        set: ({ holder, values }) =>
          keep(
            holder.id,
            GESTURES.filter((gesture) => {
              const now = holder.permissions.find(({ id }) => id === gesture)?.value
              return (values[gesture] ?? now) === AUTO
            }),
          ),
      })

      return Alone.of({
        allows: Effect.fn("stores.Alone.allows")((store: string, gesture: Gesture) =>
          Effect.map(SubscriptionRef.get(held), (now) => allowedIn(now, store).includes(gesture)),
        ),
        forget: Effect.fn("stores.Alone.forget")((store: string) => keep(store, [])),
      })
    }),
  )
}
