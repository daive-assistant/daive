import { Crafts, problemsForModel } from "@daive/sdk/server"
import { Effect, Layer } from "effect"
import { StoresPlugin } from "../../shared/plugin.ts"
import { titleOf } from "../../shared/store.ts"
import { storeRoute } from "../domain/routes.ts"
import { Items } from "./Items.ts"
import { Stores } from "./Stores.ts"

const { list_stores, add_item } = StoresPlugin.tools

const REFERENCE = `A store is one JSON file, \`<name>.json\`. Its name is lower case words joined by "_" (\`contacts\`, \`reading_list\`), 32 characters at most, and never changes.

{
  "version": 1,
  "title": "Contacts",                    // the store, in the menu
  "description": "Who I work with.",      // one sentence
  "singular": "Contact",                  // what one item is called
  "icon": "users",                        // optional: a lucide icon
  "color": "violet",                      // optional: a button color
  "schema": "schemas.contact",            // the whole name of an object schema of the project
  "titleField": "name",                   // optional: the field an item is called by
  "indexes": ["status", "company"],       // the fields the person filters by
  "list": { "layout": "table", "columns": ["status", "company"], "sort": { "field": "name" } },
  "form": [{ "title": "Who", "fields": [{ "field": "name", "width": "half" }, { "field": "notes" }] }],
  "page": [{ "fields": [{ "field": "notes" }] }, { "aside": true, "title": "About", "fields": [{ "field": "status" }] }]
}

- "schema" must exist first: write the schema (an object with its fields, each with a title and a description, and its required ones), then the store. The labels and helps of the form are those of the schema.
- "indexes" takes fields that read on one line (text, choice, number, date, yes or no, a target, a list of these), never a long text or an object.
- "list", "form" and "page" are optional: leave out each one the person asks nothing special of, and Daive makes it from the schema and follows it. "layout" is "table" or "cards". "sort" takes a field, "$created" or "$changed", and "descending": true. A field with "width": "half" shares its line. "aside" puts a section of the page in the column on the right.
- A field of type { "target": "stores.<name>" } in a schema links an item to one of another store.

The items are not in the file: ${add_item.fullName} adds one, ${list_stores.fullName} says what there is.`

/** My stores, given to Dave: their files, never their items. */
export const StoreCraft = Layer.effectDiscard(
  Effect.gen(function* () {
    const stores = yield* Stores
    const items = yield* Items
    yield* (yield* Crafts).register({
      name: "store",
      description:
        "A store: a collection of items of one shape (contacts, books, servers…) the person keeps in Daive, with its list, its form and its pages in the menu. Its shape is a schema of the project.",
      folder: stores.folder,
      files: "<name>.json",
      reference: Effect.succeed(REFERENCE),
      tools: [list_stores.fullName],
      list: Effect.map(stores.now, (all) =>
        all.map(({ name, document, issues }) => ({
          name,
          label: titleOf(name, document),
          ...(document === null ? {} : { description: document.description }),
          problems: problemsForModel(issues),
          route: storeRoute(name),
        })),
      ),
      remove: (name) =>
        Effect.gen(function* () {
          yield* stores.remove(name, (yield* stores.get(name)).digest)
          yield* items.clear(name)
        }),
    })
  }),
)
