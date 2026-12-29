import { coreClient, pluginClient, textKeyOf, until } from "@daive/sandbox/testing"
import { Allow, type CatalogSnapshot, Deny } from "@daive/sdk/contracts"
import { copyIssues } from "@daive/sdk/i18n"
import { assert, describe, expect, it, vi } from "@effect/vitest"
import { Effect, FileSystem, Path } from "effect"
import { StoresMessages } from "../src/messages.ts"
import { STORES } from "../src/sandbox/index.ts"
import { type StoreDocument, StoresPlugin, storeText } from "../src/shared/index.ts"
import {
  answered,
  askedBy,
  callTool,
  itemsOf,
  onSandbox,
  openSession,
  storesWhen,
  storeWhen,
} from "./fixtures/app.ts"

vi.setConfig({ testTimeout: 120_000 })

const CONTACTS = STORES.contacts as StoreDocument
const refusal = <A, E extends { readonly _tag: string }, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.map(Effect.flip(effect), textKeyOf)

const catalogWhen = (ok: (catalog: CatalogSnapshot) => boolean) =>
  Effect.flatMap(coreClient, (core) => until(core.WatchCatalog(), ok))
const kindsIn = (catalog: CatalogSnapshot) =>
  catalog.targetKinds
    .flatMap((one) => (one.kind.startsWith("stores.") ? [one.kind] : []))
    .toSorted()

const seeded = storesWhen(
  (all) => all.length === 3 && all.every((one) => one.issues.length === 0 && one.count > 0),
)

describe("stores", () => {
  it("follows the copy rules in its catalog", () => {
    expect(copyIssues(StoresMessages)).toEqual([])
  })

  it.live("lists my stores, their items, and what a schema that goes breaks", () =>
    onSandbox(
      Effect.gen(function* () {
        const all = yield* seeded
        assert.deepStrictEqual(
          all.map((one) => [one.name, one.count]),
          [
            ["companies", 4],
            ["contacts", 8],
            ["reading_list", 5],
          ],
        )
        const page = yield* itemsOf("contacts", {
          filters: [{ field: "status", in: ["active"] }],
          search: "security",
        })
        // In the order of the store's list: who I last talked to first.
        assert.deepStrictEqual(
          page.items.map((one) => one.id),
          ["ada", "dev"],
        )
        assert.strictEqual(page.all, 8)
        const stores = yield* pluginClient(StoresPlugin)
        assert.strictEqual(
          yield* refusal(itemsOf("contacts", { filters: [{ field: "email", in: ["x"] }] })),
          "stores.refused.filter",
        )

        const { file, digest } = yield* storeWhen("contacts")
        const fs = yield* FileSystem.FileSystem
        const path = yield* Path.Path
        const schema = path.join(path.dirname(path.dirname(file)), "schemas", "contact.json")
        const before = yield* fs.readFileString(schema)
        yield* fs.remove(schema)
        const broken = yield* storeWhen("contacts", (one) => one.issues.length > 0)
        assert.strictEqual(broken.count, 8)
        assert.strictEqual(yield* refusal(itemsOf("contacts")), "stores.refused.closed")
        yield* catalogWhen((catalog) => !kindsIn(catalog).includes("stores.contacts"))
        // Back, everything is found again.
        yield* fs.writeFileString(schema, before)
        yield* storeWhen("contacts", (one) => one.issues.length === 0)
        assert.strictEqual((yield* itemsOf("contacts")).total, 8)
        yield* catalogWhen((catalog) => kindsIn(catalog).includes("stores.contacts"))
        assert.strictEqual(
          yield* refusal(stores.DeleteStore({ name: "contacts", base: `${digest}x` })),
          "stores.refused.changed",
        )
      }),
    ),
  )

  it.live("saves a store over what I read, and deletes it with its items", () =>
    onSandbox(
      Effect.gen(function* () {
        const { file, digest } = (yield* seeded).find((one) => one.name === "contacts") ?? {
          file: "",
          digest: "",
        }
        const stores = yield* pluginClient(StoresPlugin)
        const fs = yield* FileSystem.FileSystem
        const save = (name: string, base: string | null, document = CONTACTS) =>
          stores.SaveStore({ name, document, base })
        assert.strictEqual(yield* refusal(save("contacts", null)), "stores.refused.taken")
        assert.strictEqual(yield* refusal(save("../out", null)), "stores.issue.name")
        assert.strictEqual(
          yield* refusal(save("lost", null, { ...CONTACTS, schema: "schemas.gone" })),
          "stores.refused.issues",
        )
        yield* save("contacts", digest, { ...CONTACTS, title: "People" })
        assert.strictEqual(
          yield* fs.readFileString(file),
          storeText({ ...CONTACTS, title: "People" }),
        )
        assert.strictEqual(yield* refusal(save("contacts", digest)), "stores.refused.changed")

        yield* save("people", null)
        yield* storeWhen("people")
        yield* stores.AddItem({ store: "people", values: { name: "Ada", status: "lead" } })
        const { digest: base } = yield* storeWhen("people", (one) => one.count === 1)
        yield* stores.DeleteStore({ name: "people", base })
        yield* storesWhen((all) => all.every((one) => one.name !== "people"))
        yield* save("people", null)
        yield* storeWhen("people", (one) => one.count === 0)
      }),
    ),
  )

  it.live("adds, changes and deletes items, each checked against the schema", () =>
    onSandbox(
      Effect.gen(function* () {
        yield* seeded
        const stores = yield* pluginClient(StoresPlugin)
        const add = (values: Parameters<typeof stores.AddItem>[0]["values"]) =>
          stores.AddItem({ store: "contacts", values })
        assert.strictEqual(yield* refusal(add({ name: "No status" })), "stores.refused.item")
        assert.strictEqual(
          yield* refusal(add({ name: "A", status: "lead", nope: 1 })),
          "stores.refused.item",
        )
        assert.strictEqual(
          yield* refusal(add({ name: "A", status: "lead", company: "nobody/none" })),
          "stores.refused.target",
        )
        // A reference as I paste it, once the companies are in the catalog.
        yield* catalogWhen((catalog) => kindsIn(catalog).length === 3)
        const { id } = yield* add({
          name: "Ines",
          status: "lead",
          company: "/p/stores/s/companies/i/lumen",
          email: "",
        })
        const [item] = (yield* itemsOf("contacts", { search: "ines" })).items
        assert.deepStrictEqual(item?.values, {
          name: "Ines",
          status: "lead",
          company: { kind: "stores.companies", id: "lumen", label: "Lumen Health" },
        })
        const base = item?.updatedAt ?? 0
        const update = (values: Parameters<typeof add>[0]) =>
          stores.UpdateItem({ store: "contacts", id, values, base })
        yield* update({ company: null, status: "active" })
        assert.strictEqual(yield* refusal(update({ status: "gone" })), "stores.refused.itemChanged")
        const after = yield* until(
          stores.WatchItem({ store: "contacts", id }),
          (one) => one?.values.status === "active",
        )
        assert.deepStrictEqual(after?.values, { name: "Ines", status: "active" })
        yield* stores.DeleteItems({ store: "contacts", ids: [id, "ada"] })
        yield* until(stores.WatchItem({ store: "contacts", id }), (one) => one === null)
        assert.strictEqual((yield* itemsOf("contacts")).all, 7)
        assert.strictEqual(
          yield* refusal(stores.DeleteItems({ store: "contacts", ids: [id] })),
          "stores.refused.itemUnknown",
        )
      }),
    ),
  )

  it.live("gives each store to the catalog: a kind of target, and its functions", () =>
    onSandbox(
      Effect.gen(function* () {
        const catalog = yield* catalogWhen((one) => kindsIn(one).length === 3)
        assert.deepStrictEqual(kindsIn(catalog), [
          "stores.companies",
          "stores.contacts",
          "stores.reading_list",
        ])
        const contacts = catalog.functions.filter((one) => one.id.startsWith("stores.contacts_"))
        assert.deepStrictEqual(contacts.map((one) => [one.id, one.effect]).toSorted(), [
          ["stores.contacts_add", "write"],
          ["stores.contacts_get", "read"],
          ["stores.contacts_list", "read"],
          ["stores.contacts_remove", "write"],
          ["stores.contacts_update", "write"],
        ])
        // What a script reads here may have been copied from anywhere.
        const list = contacts.find((one) => one.id === "stores.contacts_list")
        assert.strictEqual(list?.trust, "outside")
        const core = yield* coreClient
        const [target] = yield* core.ListParsedTargets({ text: "contacts/ada" })
        assert.strictEqual(target?.label, "Ada Moreau")
        assert.strictEqual(target?.href, "/p/stores/s/contacts/i/ada")
      }),
    ),
  )

  it.live("offers the items of a schema to a relation, and keeps its key for one", () =>
    onSandbox(
      Effect.gen(function* () {
        yield* seeded
        yield* catalogWhen((one) => kindsIn(one).length === 3)
        const core = yield* coreClient
        const stores = yield* pluginClient(StoresPlugin)
        const offered = (kind: string, search: string) =>
          Effect.map(core.ListRelationItems({ kind, search }), (all) =>
            all.map(({ ref, label }) => [ref.kind, ref.id, label]),
          )
        // A company is known by its name, the key of its schema; a contact by its id.
        assert.deepStrictEqual(yield* offered("schemas.company", "lum"), [
          ["schemas.company", "Lumen Health", "Lumen Health"],
        ])
        assert.deepStrictEqual(yield* offered("schemas.contact", "moreau"), [
          ["schemas.contact", "ada", "Ada Moreau"],
        ])
        assert.deepStrictEqual(yield* offered("stores.contacts", "moreau"), [
          ["stores.contacts", "ada", "Ada Moreau"],
        ])
        assert.deepStrictEqual(yield* offered("schemas.gone", ""), [])

        const ref = { kind: "schemas.contact", id: "ada" }
        const [ada] = yield* until(
          core.WatchRelationItems({ refs: [ref, { ...ref, id: "nobody" }] }),
          (all) => all.length === 1,
        )
        assert.strictEqual(ada?.target.href, "/p/stores/s/contacts/i/ada")
        assert.strictEqual(ada?.values.status, "active")

        // What a script or Claude writes as words is the item they name.
        const { id } = yield* stores.AddItem({
          store: "reading_list",
          values: { title: "Thinking", state: "read", recommended_by: ["Ada Moreau", "dev"] },
        })
        const book = yield* until(
          stores.WatchItem({ store: "reading_list", id }),
          (one) => one !== null,
        )
        assert.deepStrictEqual(book?.values.recommended_by, [
          { kind: "schemas.contact", id: "ada", label: "Ada Moreau" },
          { kind: "schemas.contact", id: "dev", label: "Dev Anand" },
        ])
        assert.strictEqual(
          yield* refusal(
            stores.UpdateItem({
              store: "reading_list",
              id,
              values: { recommended_by: ["Nobody"] },
              base: book?.updatedAt ?? 0,
            }),
          ),
          "stores.refused.target",
        )

        const add = (name: string) =>
          stores.AddItem({ store: "companies", values: { name, sector: "retail" } })
        assert.strictEqual(yield* refusal(add("Lumen Health")), "stores.refused.key")
        // Two at once: one alone has the key.
        const both = yield* Effect.all([Effect.exit(add("Nova")), Effect.exit(add("Nova"))], {
          concurrency: "unbounded",
        })
        assert.deepStrictEqual(both.map((one) => one._tag).toSorted(), ["Failure", "Success"])
        const [nova] = (yield* itemsOf("companies", { search: "nova" })).items
        assert.strictEqual(
          yield* refusal(
            stores.UpdateItem({
              store: "companies",
              id: nova?.id ?? "",
              values: { name: "Lumen Health" },
              base: nova?.updatedAt ?? 0,
            }),
          ),
          "stores.refused.key",
        )
      }),
    ),
  )

  it.live("Claude reads my stores, and asks me before it writes", () =>
    onSandbox(
      Effect.gen(function* () {
        yield* seeded
        const core = yield* coreClient
        const id = yield* openSession
        yield* callTool(id, "find_items", { store: "contacts", where: { status: "lead" } })
        const found = yield* answered(id)
        assert.isFalse(found.isError, JSON.stringify(found))
        assert.include(JSON.stringify(found), "Grace Oduya")
        assert.notInclude(JSON.stringify(found), "Ada Moreau")

        yield* callTool(id, "update_item", {
          store: "contacts",
          id: "grace",
          values: { status: "active" },
        })
        const asked = yield* askedBy(id)
        assert.include(JSON.stringify(asked), "lead → active")
        yield* core.AnswerPermission({
          id,
          requestId: asked.id,
          decision: new Allow({}),
        })
        assert.isFalse((yield* answered(id, 2)).isError)
        const stores = yield* pluginClient(StoresPlugin)
        yield* until(
          stores.WatchItem({ store: "contacts", id: "grace" }),
          (one) => one?.values.status === "active",
        )

        // I let Claude change this store alone: no card for a change, one still for the rest.
        const book = yield* until(core.WatchPermissions(), (all) =>
          all.some((one) => one.owner === "stores" && one.holders.length === 3),
        )
        const holder = book
          .find((one) => one.owner === "stores")
          ?.holders.find((one) => one.id === "contacts")
        assert.isTrue(holder?.permissions.every((one) => one.value === "ask"))
        yield* core.SetPermissions({
          owner: "stores",
          book: "stores",
          holder: "contacts",
          digest: holder?.digest ?? "",
          values: { update: "auto" },
        })
        yield* callTool(id, "update_item", {
          store: "contacts",
          id: "grace",
          values: { status: "lead" },
        })
        assert.isFalse((yield* answered(id, 3)).isError)
        yield* until(
          stores.WatchItem({ store: "contacts", id: "grace" }),
          (one) => one?.values.status === "lead",
        )
        yield* callTool(id, "remove_item", { store: "contacts", id: "grace" })
        const kept = yield* askedBy(id)
        yield* core.AnswerPermission({ id, requestId: kept.id, decision: new Deny({ reason: "" }) })
        assert.isTrue((yield* answered(id, 4)).isError)

        // Deleted, a store takes my yes with it.
        const { digest } = yield* storeWhen("contacts")
        yield* stores.DeleteStore({ name: "contacts", base: digest })
        yield* stores.SaveStore({ name: "contacts", document: CONTACTS, base: null })
        const again = yield* until(core.WatchPermissions(), (all) =>
          all.some(
            (one) =>
              one.owner === "stores" &&
              one.holders.some(
                ({ id: name, permissions }) =>
                  name === "contacts" && permissions.every(({ value }) => value === "ask"),
              ),
          ),
        )
        assert.isDefined(again)

        // What does not fit is refused before any card, with why.
        yield* callTool(id, "add_item", { store: "contacts", values: { name: "Nobody" } })
        const refused = yield* answered(id, 5)
        assert.isTrue(refused.isError)
        assert.include(JSON.stringify(refused), "status")
      }),
    ),
  )
})
