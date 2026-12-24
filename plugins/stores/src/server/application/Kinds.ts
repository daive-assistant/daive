import {
  entityRefOf,
  issueWords,
  literal,
  type RecordType,
  type Refused,
  TargetMissing,
  type Value,
} from "@daive/sdk/contracts"
import { Catalog, OperationFailed, operation, targetKind } from "@daive/sdk/server"
import { Effect, Exit, Layer, Scope, Stream } from "effect"
import { StoresMessages } from "../../messages.ts"
import { type Item, itemTitle, type Values } from "../../shared/items.ts"
import { StoresPlugin } from "../../shared/plugin.ts"
import { MOST_ITEMS } from "../../shared/query.ts"
import { fieldLabelText, singularOf, titleFieldOf, titleOf } from "../../shared/store.ts"
import {
  addPreview,
  fittingValues,
  givenItem,
  itemTypeFor,
  listInputs,
  output,
  partialOf,
  queryOf,
  refOf,
  removePreview,
  targetFieldName,
  updatePreview,
  wholeKind,
} from "../domain/calls.ts"
import { itemOfReference, itemRoute } from "../domain/routes.ts"
import { type Hand, Items } from "./Items.ts"
import { type OpenStore, openOf, Stores } from "./Stores.ts"

const t = StoresMessages.text
/**
 * A function is not told what the run that calls it read: what a script writes may be anyone's text,
 * so it is marked, and what it reads marks the run.
 */
const SCRIPT: Hand = { by: "script", outside: true }

/** Why a call is refused, for the code or the model that made it. */
export const failedOf = ({ message, issues = [] }: Refused): OperationFailed =>
  new OperationFailed({
    message,
    reason: [
      "The store refused it",
      ...issues.map((one) => `${one.at ?? "it"}: ${issueWords(one)}`),
    ].join("; "),
  })

/** The first address an item holds: its page elsewhere. */
const urlOf = (type: RecordType, item: Item): string | null => {
  const field = Object.keys(type.record).find((name) => type.record[name] === "url")
  const value = field === undefined ? null : item.values[field]
  return typeof value === "string" ? value : null
}

/**
 * The items of `store` as targets (`stores.<name>`): my actions, my automations and my spaces work
 * on them as on any other. What they hold is a colleague's text to who reads it: mine, Claude's or
 * a script's, which may have copied it from anywhere.
 */
const kindOf = (store: OpenStore, items: Items["Service"]) => {
  const { name, document, type } = store
  const singular = singularOf(name, document)
  const title = titleFieldOf(type, document)
  return targetKind<Item>({
    kind: name,
    label: literal(singular),
    plural: literal(titleOf(name, document)),
    modelName: singular.toLowerCase(),
    trust: "team",
    fields: Object.fromEntries(
      Object.entries(type.record).map(([field, of]) => [
        targetFieldName(field),
        {
          type: of,
          label: fieldLabelText(type, field),
          description: type.about?.[field]?.description ?? `The field ${field} of the item.`,
          trust: "team" as const,
        },
      ]),
    ),
    identify: (item) => {
      const called = itemTitle(item, type, title)
      return {
        id: item.id,
        label: called,
        title: called,
        url: urlOf(type, item),
        href: itemRoute(name, item.id),
        name: `${singular} ${called}`,
      }
    },
    values: (item) =>
      Object.fromEntries(
        Object.entries(fittingValues(type, item.values)).map(([field, value]) => [
          targetFieldName(field),
          value,
        ]),
      ),
    // A relation to the schema points to the items too, by the key it says.
    shaped: {
      schema: document.schema,
      values: (item) => fittingValues(type, item.values),
    },
    outside: (item) => item.outside === true,
    resolve: (id) =>
      items
        .get(name, id)
        .pipe(
          Effect.mapError(
            ({ message }) =>
              new TargetMissing({ ref: entityRefOf(StoresPlugin.id, name, id), message }),
          ),
        ),
    parse: (text) => {
      const found = itemOfReference(text)
      return found === null || found.store !== name
        ? Effect.succeed(null)
        : items.get(name, found.id).pipe(
            Effect.as({ kind: wholeKind(name), id: found.id }),
            Effect.catch(() => Effect.succeed(null)),
          )
    },
    // An item is of no folder: I pick where.
    workspaceFor: (_item, workspaces) => ({
      _tag: "Pick",
      options: workspaces.filter((one) => one.available).map((one) => one.id),
      linked: [],
    }),
  })
}

const record = (value: Value | undefined): Values =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Values) : {}

/** What the code I write does with the items of `store`: `<store>_list`, `_get`, `_add`, `_update`, `_remove`. */
const functionsOf = (store: OpenStore, items: Items["Service"]) => {
  const { name, document, type, keyField } = store
  const title = titleOf(name, document)
  const singular = singularOf(name, document)
  const base = { kind: name, targetless: true, trust: "team" } as const
  const id = {
    name: "id",
    type: "string",
    label: t("fn.id"),
  } as const
  const found = (input: Values) => items.get(name, String(input.id))
  const created = output(
    "item",
    { target: wholeKind(name) },
    literal(singular),
    "The item, as a target.",
  )
  return [
    operation<null>({
      ...base,
      id: `${name}_list`,
      label: t("fn.list", { title }),
      description: `Reads the items of the store ${title}: those that hold the words of search and the values asked of its indexed fields, ${MOST_ITEMS} at most at a time.`,
      inputs: listInputs(store),
      outputs: [
        output("items", { list: itemTypeFor(type) }, literal(title), "The items."),
        output("total", "integer", t("fn.total"), "How many there are, those left out included."),
      ],
      effect: "read",
      trust: "outside",
      run: (_none, input) =>
        items.settled(type, record(input.where)).pipe(
          Effect.flatMap((where) =>
            items.find(name, queryOf(type, { ...input, where }, MOST_ITEMS)),
          ),
          Effect.map((page) => ({
            items: page.items.map((item) => givenItem(type, item)),
            total: page.total,
          })),
          Effect.mapError(failedOf),
        ),
    }),
    operation<null>({
      ...base,
      id: `${name}_get`,
      label: t("fn.get", { name: singular }),
      description: `Reads one item of the store ${title} by its id${keyField === null ? "" : `, or by its ${keyField}`}.`,
      inputs: [id],
      outputs: [output("item", itemTypeFor(type), literal(singular), "The item.")],
      effect: "read",
      trust: "outside",
      run: (_none, input) =>
        found(input).pipe(
          Effect.map((item) => ({ item: givenItem(type, item) })),
          Effect.mapError(failedOf),
        ),
    }),
    operation<null>({
      ...base,
      id: `${name}_add`,
      label: t("fn.add", { name: singular }),
      description: `Adds an item to the store ${title}.`,
      inputs: [{ name: "values", type, label: t("fn.values") }],
      outputs: [output("id", "string", t("fn.id"), "The id of the new item."), created],
      effect: "write",
      confirm: {
        preview: (_none, input) =>
          items.prepare(name, record(input.values)).pipe(
            Effect.map(({ given }) => addPreview(store, given)),
            Effect.mapError(failedOf),
          ),
        allow: t("card.allow"),
      },
      run: (_none, input) =>
        items.add(name, record(input.values), SCRIPT).pipe(
          Effect.map((item) => ({ id: item.id, item: refOf(store, item) })),
          Effect.mapError(failedOf),
        ),
    }),
    operation<null>({
      ...base,
      id: `${name}_update`,
      label: t("fn.update", { name: singular }),
      description: `Changes some fields of an item of the store ${title}: those left out stay, null empties one.`,
      inputs: [id, { name: "values", type: partialOf(type), label: t("fn.values") }],
      outputs: [],
      effect: "write",
      confirm: {
        preview: (_none, input) =>
          items.prepare(name, record(input.values), String(input.id)).pipe(
            Effect.map(({ before, given }) => updatePreview(store, before, given)),
            Effect.mapError(failedOf),
          ),
        allow: t("card.allow"),
      },
      run: (_none, input) =>
        items
          .update({ store: name, id: String(input.id), values: record(input.values) }, SCRIPT)
          .pipe(Effect.as({}), Effect.mapError(failedOf)),
    }),
    operation<null>({
      ...base,
      id: `${name}_remove`,
      label: t("fn.remove", { name: singular }),
      description: `Deletes an item of the store ${title}, for good.`,
      inputs: [id],
      outputs: [],
      effect: "write",
      confirm: {
        preview: (_none, input) =>
          found(input).pipe(
            Effect.map((item) => removePreview(store, item)),
            Effect.mapError(failedOf),
          ),
        allow: t("card.allow"),
      },
      run: (_none, input) =>
        items
          .remove(name, [String(input.id)], SCRIPT)
          .pipe(Effect.as({}), Effect.mapError(failedOf)),
    }),
  ]
}

/** What the catalog is told of a store: anything else of its file changes nothing there. */
const keyOf = ({ name, document, type, keyField }: OpenStore): string =>
  JSON.stringify([
    singularOf(name, document),
    titleOf(name, document),
    titleFieldOf(type, document),
    document.indexes,
    document.schema,
    keyField,
    type,
  ])

/**
 * Gives the catalog each store that opens, for as long as it does: its items as a kind of target,
 * and the functions of the code I write. One that changed is taken back, then given again.
 */
export const Kinds = Layer.effectDiscard(
  Effect.gen(function* () {
    const catalog = yield* Catalog
    const stores = yield* Stores
    const items = yield* Items
    const parent = yield* Effect.scope
    const held = new Map<string, { readonly key: string; readonly scope: Scope.Closeable }>()

    const register = (store: OpenStore) =>
      Effect.gen(function* () {
        yield* catalog.registerTargetKind(kindOf(store, items))
        yield* Effect.forEach(functionsOf(store, items), (one) => catalog.registerFunction(one))
        yield* catalog.publish(
          store.name,
          items.changes.pipe(
            Stream.map((all) => all.get(store.name)),
            Stream.filter((held) => held !== undefined),
            Stream.changesWith((a, b) => a === b),
            Stream.map((held): ReadonlyArray<Item> => [...held.values()]),
          ),
        )
      })

    yield* stores.changes.pipe(
      Stream.map((all) => all.flatMap((one) => openOf(one) ?? [])),
      Stream.runForEach((all) =>
        Effect.gen(function* () {
          const keys = new Map(all.map((store) => [store.name, keyOf(store)]))
          for (const [name, { key, scope }] of held) {
            if (keys.get(name) === key) continue
            held.delete(name)
            yield* Scope.close(scope, Exit.void)
          }
          for (const store of all) {
            if (held.has(store.name)) continue
            const scope = yield* Scope.fork(parent)
            const done = yield* register(store).pipe(Scope.provide(scope), Effect.exit)
            if (Exit.isSuccess(done)) {
              held.set(store.name, { key: keyOf(store), scope })
            } else {
              yield* Scope.close(scope, Exit.void)
              yield* Effect.logWarning(
                `The store ${store.name} could not be given to the catalog.`,
                done.cause,
              )
            }
          }
        }),
      ),
      Effect.forkScoped,
    )
  }),
)
