import { definePlugin, event, field, tool } from "@daive/sdk/plugin"
import { Schema } from "effect"
import { StoresMessages } from "../messages.ts"
import { Values } from "./items.ts"
import { StoresRpcs } from "./rpcs.ts"

const t = StoresMessages.text

const Store = Schema.String.annotate({ description: "The store's name, as list_stores gives it." })
const Id = Schema.String.annotate({ description: "The item's id." })

/** What every event of an item says: which one and whose hand, never what it holds. */
const fields = {
  store: field.string(),
  item: field.string(),
  by: field.choice(["me", "claude", "script"]),
}

/** The Stores plugin, declared once, which every side takes by reference. */
export const StoresPlugin = definePlugin("stores", {
  rpcs: StoresRpcs,
  events: {
    itemAdded: event({
      label: t("event.added"),
      description:
        "An item was added to a store of the person: the store's name, the item's id, and who did it (me, claude, script).",
      fields,
    }),
    itemChanged: event({
      label: t("event.changed"),
      description:
        "An item of a store of the person changed: the store's name, the item's id, and who did it (me, claude, script).",
      fields,
    }),
    itemRemoved: event({
      label: t("event.removed"),
      description:
        "An item was deleted from a store of the person: the store's name, the id it had, and who did it (me, claude, script).",
      fields,
    }),
  },
  tools: {
    list_stores: tool({
      description:
        "Lists the person's stores: collections of items of one shape (contacts, books, servers…) they keep in Daive. Each with its name, what it holds, how many items, the fields of an item with their types, and those find_items filters by.",
      parameters: Schema.Struct({}),
    }),
    find_items: tool({
      description:
        "Finds items of a store of the person: by words, by the values of its indexed fields, or by id. Gives 20 at a time, the last changed first, with the total.",
      parameters: Schema.Struct({
        store: Store,
        search: Schema.optionalKey(
          Schema.String.annotate({ description: "Words the item must all hold." }),
        ),
        where: Schema.optionalKey(
          Values.annotate({ description: "The value each of these indexed fields must hold." }),
        ),
        id: Schema.optionalKey(Id),
        offset: Schema.optionalKey(
          Schema.Int.annotate({ description: "How many to skip: 0 without it." }),
        ),
      }),
    }),
    add_item: tool({
      description:
        "Adds an item to a store of the person. It asks them first, with what the item holds, unless they let this store take it.",
      parameters: Schema.Struct({
        store: Store,
        values: Values.annotate({ description: "What it holds, by field, as list_stores says." }),
      }),
    }),
    update_item: tool({
      description:
        "Changes some fields of an item of a store of the person; those left out stay, null empties one. It asks them first, with what changes, unless they let this store take it.",
      parameters: Schema.Struct({
        store: Store,
        id: Id,
        values: Values.annotate({ description: "The new value of each field to change." }),
      }),
    }),
    remove_item: tool({
      description:
        "Deletes an item of a store of the person, for good. It asks them first, unless they let this store take it.",
      parameters: Schema.Struct({ store: Store, id: Id }),
    }),
  },
})
