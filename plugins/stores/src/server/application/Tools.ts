import { type Refused, schemaOfType } from "@daive/sdk/contracts"
import { type SessionCall, SessionTools } from "@daive/sdk/server"
import { Effect, Layer } from "effect"
import { StoresMessages } from "../../messages.ts"
import type { Item } from "../../shared/items.ts"
import { StoresPlugin } from "../../shared/plugin.ts"
import { singularOf, titleOf } from "../../shared/store.ts"
import { addPreview, givenItem, queryOf, removePreview, updatePreview } from "../domain/calls.ts"
import { indexesOf } from "../domain/query.ts"
import { itemRoute } from "../domain/routes.ts"
import { Alone, type Gesture } from "./Alone.ts"
import { type Hand, Items } from "./Items.ts"
import { failedOf } from "./Kinds.ts"
import { openOf, Stores } from "./Stores.ts"

const t = StoresMessages.text

/** How many items one answer gives. */
const GIVEN = 20

const forModel = (refused: Refused) => ({ message: failedOf(refused).reason })

const handOf = ({ session }: SessionCall): Hand => ({
  by: "claude",
  outside: session.readOutside,
})

/**
 * What Claude does with my stores in any session: it reads them freely, and asks me before each
 * write, with what it holds, but those I let it make alone in that store (`Alone`). What it writes after it read text from outside is marked so.
 */
export const Tools = Layer.effectDiscard(
  Effect.gen(function* () {
    const tools = yield* SessionTools
    const stores = yield* Stores
    const items = yield* Items
    const alone = yield* Alone
    const { list_stores, find_items, add_item, update_item, remove_item } = StoresPlugin.tools

    /**
     * A write asks me, is held in a dry run and refused with nobody behind the session: what I let
     * Claude do alone lifts the first of the three only.
     */
    const unlessAlone = (gesture: Gesture) => ({
      acts: true,
      when: ({ store }: { readonly store: string }, { session: { grant } }: SessionCall) =>
        grant.shadow || grant.behind === "nobody"
          ? Effect.succeed(true)
          : Effect.map(alone.allows(store, gesture), (allowed) => !allowed),
    })

    const markRead = (read: ReadonlyArray<Item>, call: SessionCall) =>
      read.some((item) => item.outside === true) && call.markOutside !== undefined
        ? call.markOutside
        : Effect.void

    yield* tools.register(list_stores, {
      everywhere: true,
      offered: true,
      trust: "team",
      label: t("tool.list"),
      handler: () =>
        Effect.gen(function* () {
          const open = (yield* stores.now).flatMap((one) => openOf(one) ?? [])
          const counts = yield* Effect.forEach(open, (store) =>
            items.find(store.name, queryOf(store.type, {}, 1)).pipe(
              Effect.map((page) => page.all),
              Effect.mapError(forModel),
            ),
          )
          return open.map(({ name, document, type }, at) => ({
            store: name,
            title: titleOf(name, document),
            description: document.description,
            item: singularOf(name, document),
            items: counts[at] ?? 0,
            fields: schemaOfType(type),
            filters: indexesOf(type, document),
          }))
        }),
    })

    yield* tools.register(find_items, {
      everywhere: true,
      offered: true,
      trust: "team",
      label: t("tool.find"),
      handler: ({ store: name, search, where, id, offset }, call) =>
        Effect.gen(function* () {
          const store = yield* stores.open(name)
          const page =
            id === undefined
              ? yield* items.find(
                  name,
                  queryOf(
                    store.type,
                    {
                      ...(search === undefined ? {} : { search }),
                      ...(offset === undefined ? {} : { offset }),
                      where: yield* items.settled(store.type, where ?? {}),
                    },
                    GIVEN,
                  ),
                )
              : { items: [yield* items.get(name, id)], total: 1 }
          yield* markRead(page.items, call)
          return {
            total: page.total,
            items: page.items.map((item) => ({
              ...givenItem(store.type, item),
              page: itemRoute(name, item.id),
            })),
          }
        }).pipe(Effect.mapError(forModel)),
    })

    yield* tools.register(add_item, {
      everywhere: true,
      offered: true,
      label: t("tool.add"),
      confirm: {
        ...unlessAlone("add"),
        preview: ({ store: name, values }) =>
          items.prepare(name, values).pipe(
            Effect.map(({ store, given }) => addPreview(store, given)),
            Effect.mapError(failedOf),
          ),
        allow: t("card.allow"),
      },
      handler: ({ store, values }, call) =>
        items.add(store, values, handOf(call)).pipe(
          Effect.map((item) => ({ id: item.id, page: itemRoute(store, item.id) })),
          Effect.mapError(forModel),
        ),
    })

    yield* tools.register(update_item, {
      everywhere: true,
      offered: true,
      label: t("tool.update"),
      confirm: {
        ...unlessAlone("update"),
        preview: ({ store: name, id, values }) =>
          items.prepare(name, values, id).pipe(
            Effect.map(({ store, before, given }) => updatePreview(store, before, given)),
            Effect.mapError(failedOf),
          ),
        allow: t("card.allow"),
      },
      handler: ({ store, id, values }, call) =>
        items.update({ store, id, values }, handOf(call)).pipe(
          Effect.map((item) => ({ id: item.id, page: itemRoute(store, item.id) })),
          Effect.mapError(forModel),
        ),
    })

    yield* tools.register(remove_item, {
      everywhere: true,
      offered: true,
      label: t("tool.remove"),
      confirm: {
        ...unlessAlone("remove"),
        preview: ({ store: name, id }) =>
          Effect.gen(function* () {
            return removePreview(yield* stores.open(name), yield* items.get(name, id))
          }).pipe(Effect.mapError(failedOf)),
        allow: t("card.allow"),
      },
      handler: ({ store, id }, call) =>
        items
          .remove(store, [id], handOf(call))
          .pipe(Effect.as({ removed: id }), Effect.mapError(forModel)),
    })
  }),
)
