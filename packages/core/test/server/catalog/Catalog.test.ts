import {
  type ActionDef,
  type CatalogSnapshot,
  type EventKind,
  literal,
  TargetMissing,
  type ViewInfo,
} from "@daive/sdk/contracts"
import type { ActionKind, OperationSpec, TargetKind } from "@daive/sdk/server"
import { assert, describe, it } from "@effect/vitest"
import { Effect, Exit, Option, Scope, Stream, SubscriptionRef } from "effect"
import { Catalog, CORE_OWNER, catalogFacetOf, Planner } from "../../../src/server/catalog/index.ts"
import { ToolRegistry } from "../../../src/server/sessions/index.ts"
import { eventually, first, keyOf } from "../../helpers.ts"
import { defectOf, setRows, withCatalog } from "./catalogKit.ts"

interface Thing {
  readonly id: string
}

const THING = "hello.thing"

/** A kind of target named `kind` in its plugin, as a plugin would write it. */
const thingKind = (
  kind = "thing",
  overrides: Partial<TargetKind<Thing>> = {},
): TargetKind<Thing> => ({
  kind,
  label: literal("Thing"),
  plural: literal("Things"),
  trust: "team",
  fields: {
    size: { type: "number", label: literal("Size"), description: "Its size.", trust: "own" },
    notes: {
      type: "markdown",
      label: literal("Notes"),
      description: "Read on demand.",
      trust: "team",
      read: (thing) => Effect.succeed(`notes of ${thing.id}`),
    },
  },
  stages: [{ id: "open", label: literal("Open"), rule: literal("Open"), tone: "neutral" }],
  views: [
    { id: "mine", label: literal("Mine"), stages: ["open"] },
    { id: "others", label: literal("Others"), stages: [] },
  ],
  identify: (thing) => ({
    id: thing.id,
    label: `thing#${thing.id}`,
    title: `Thing ${thing.id}`,
    url: null,
    href: null,
    name: `thing-${thing.id}`,
  }),
  values: () => ({ size: 3 }),
  stagesOf: () => ["open"],
  resolve: (id) =>
    id === "gone"
      ? Effect.fail(new TargetMissing({ ref: { kind: THING, id }, message: literal("gone") }))
      : Effect.succeed({ id }),
  parse: (text) =>
    Effect.succeed(
      text.startsWith("thing#") ? { kind: THING, id: text.slice("thing#".length) } : null,
    ),
  workspaceFor: () => ({ _tag: "Nowhere", reason: literal("nowhere") }),
  ...overrides,
})

const definition = (name: string): ActionDef => ({
  name,
  label: literal(name),
  description: literal(name),
  inputs: [],
  outputs: [],
  bindings: [],
  effects: "read",
  issues: [],
})

const reviewKind = (kind = "review"): ActionKind => ({
  kind,
  label: literal("Review"),
  definitions: Stream.make([definition("deep"), definition("quick")]),
  start: () => Effect.void,
})

const readOperation = (id = "read", kind = "thing"): OperationSpec<Thing> => ({
  id,
  kind,
  label: literal("Read"),
  description: "Reads it.",
  inputs: [],
  outputs: [],
  effect: "read",
  trust: "team",
  run: () => Effect.succeed({}),
})

/** Registers in a scope of its own, closed at once: what a plugin that fails to load does. */
const tryRegister = <R>(register: Effect.Effect<void, never, Scope.Scope | R>) =>
  Effect.exit(Effect.scoped(register))

const currentSnapshot = (catalog: Catalog["Service"]) => first(catalog.snapshot)

/** The kinds plugins registered: the core's `workspace` and `worktree` are always there. */
const pluginKinds = (snapshot: CatalogSnapshot) =>
  snapshot.targetKinds.filter((kind) => kind.plugin !== CORE_OWNER)

describe("Catalog", () => {
  it.live("names a plugin's kinds by its local names, and the core's as they are", () =>
    withCatalog(() =>
      Effect.gen(function* () {
        const catalog = yield* Catalog
        yield* catalog.registerTargetKind("hello", thingKind())
        const snapshot = yield* currentSnapshot(catalog)
        assert.deepStrictEqual(
          snapshot.targetKinds.map((kind) => [kind.kind, kind.plugin]),
          [
            ["workspace", "core"],
            ["worktree", "core"],
            [THING, "hello"],
          ],
        )
      }).pipe(Effect.scoped),
    ),
  )

  it.live("refuses a kind named by a whole name, another plugin's prefix, or badly", () =>
    withCatalog(() =>
      Effect.gen(function* () {
        const catalog = yield* Catalog
        const foreign = yield* tryRegister(
          catalog.registerTargetKind("hello", thingKind("forge.merge_request")),
        )
        assert.include(defectOf(foreign), "local name")
        const own = yield* tryRegister(catalog.registerTargetKind("hello", thingKind(THING)))
        assert.include(defectOf(own), "local name")
        const badName = yield* tryRegister(catalog.registerTargetKind("hello", thingKind("Thing")))
        assert.include(defectOf(badName), "no valid name")
        const core = yield* tryRegister(
          catalog.registerTargetKind("core", thingKind("core.workspace")),
        )
        assert.include(defectOf(core), "local name")
        const action = yield* tryRegister(
          catalog.registerActionKind("hello", reviewKind("hello.review")),
        )
        assert.include(defectOf(action), "local name")

        // Nothing of a refused registration stays.
        const after = yield* currentSnapshot(catalog)
        assert.deepStrictEqual(pluginKinds(after), [])
        assert.deepStrictEqual(after.actionKinds, [])
      }),
    ),
  )

  it.live("refuses a kind registered twice, a built-in field, a view's unknown stage", () =>
    withCatalog(() =>
      Effect.gen(function* () {
        const catalog = yield* Catalog
        const scope = yield* Scope.make()
        yield* Scope.provide(scope)(catalog.registerTargetKind("hello", thingKind()))
        const twice = yield* tryRegister(catalog.registerTargetKind("hello", thingKind()))
        assert.include(defectOf(twice), "registered twice")
        // Another plugin's kind of the same local name is another kind.
        yield* Scope.provide(scope)(catalog.registerTargetKind("other", thingKind()))
        const builtin = yield* tryRegister(
          catalog.registerTargetKind(
            "hello",
            thingKind("other", {
              fields: {
                title: { type: "string", label: literal("Title"), description: "", trust: "own" },
              },
            }),
          ),
        )
        assert.include(defectOf(builtin), `the field "title"`)
        const view = yield* tryRegister(
          catalog.registerTargetKind(
            "hello",
            thingKind("viewed", {
              views: [{ id: "mine", label: literal("Mine"), stages: ["closed"] }],
            }),
          ),
        )
        assert.include(defectOf(view), `the stage "closed"`)
        assert.deepStrictEqual(
          pluginKinds(yield* currentSnapshot(catalog)).map((kind) => kind.kind),
          [THING, "other.thing"],
        )
        yield* Scope.close(scope, Exit.void)
      }),
    ),
  )

  it.live("refuses an operation on another plugin's kind, or on none of its own", () =>
    withCatalog(() =>
      Effect.gen(function* () {
        const catalog = yield* Catalog
        const scope = yield* Scope.make()
        yield* Scope.provide(scope)(catalog.registerTargetKind("hello", thingKind()))

        const whole = yield* tryRegister(
          catalog.registerOperation("hello", readOperation("hello.read")),
        )
        assert.include(defectOf(whole), "local name")
        const foreign = yield* tryRegister(
          catalog.registerOperation("other", readOperation("read", THING)),
        )
        assert.include(defectOf(foreign), "its own plugin")
        const unknown = yield* tryRegister(
          catalog.registerOperation("hello", readOperation("read", "nothing")),
        )
        assert.include(defectOf(unknown), "did not register")
        const notOwn = yield* tryRegister(catalog.registerOperation("other", readOperation()))
        assert.include(defectOf(notOwn), "did not register")
        const publish = yield* tryRegister(
          catalog.publish("other", THING, Stream.make([{ id: "1" }])),
        )
        assert.include(defectOf(publish), "local name")

        yield* Scope.provide(scope)(catalog.registerOperation("hello", readOperation()))
        const [operation] = (yield* currentSnapshot(catalog)).operations
        assert.deepStrictEqual(
          [operation?.id, operation?.plugin, operation?.kind, operation?.confirm],
          ["hello.read", "hello", THING, false],
        )
        yield* Scope.close(scope, Exit.void)
      }),
    ),
  )

  it.live("keeps the functions apart from the operations: one name may be both, never a tool", () =>
    withCatalog(() =>
      Effect.gen(function* () {
        const catalog = yield* Catalog
        const scope = yield* Scope.make()
        yield* Scope.provide(scope)(catalog.registerTargetKind("hello", thingKind()))
        yield* Scope.provide(scope)(catalog.registerOperation("hello", readOperation()))
        const before = yield* currentSnapshot(catalog)
        assert.deepStrictEqual(before.functions, [])

        const one = yield* Scope.make()
        yield* Scope.provide(one)(catalog.registerFunction("hello", readOperation()))
        yield* Scope.provide(one)(catalog.registerFunction("hello", readOperation("count")))
        const both = yield* currentSnapshot(catalog)
        assert.deepStrictEqual(
          both.functions.map((fn) => [fn.id, fn.plugin, fn.kind]),
          [
            ["hello.read", "hello", THING],
            ["hello.count", "hello", THING],
          ],
        )
        assert.deepStrictEqual(both.operations, before.operations)
        // No session is given one: the only derived tool is the operation's.
        const tools = yield* (yield* ToolRegistry).registered
        assert.deepStrictEqual(
          tools.filter((it) => it.owner === "hello").map((it) => it.name),
          ["hello_read"],
        )

        // The same checks as an operation's.
        const twice = yield* tryRegister(catalog.registerFunction("hello", readOperation()))
        assert.include(defectOf(twice), "registered twice")
        const foreign = yield* tryRegister(catalog.registerFunction("other", readOperation()))
        assert.include(defectOf(foreign), "did not register")

        yield* Scope.close(one, Exit.void)
        const after = yield* currentSnapshot(catalog)
        assert.deepStrictEqual([after.functions, after.operations], [[], before.operations])
        yield* Scope.close(scope, Exit.void)
      }),
    ),
  )

  it.live("gives an action kind one owner: a second owner of its name dies", () =>
    withCatalog(() =>
      Effect.gen(function* () {
        const catalog = yield* Catalog
        const scope = yield* Scope.make()
        yield* Scope.provide(scope)(catalog.registerActionKind("reviews", reviewKind()))
        const other = yield* tryRegister(catalog.registerActionKind("other", reviewKind()))
        assert.include(defectOf(other), "held by reviews")
        const twice = yield* tryRegister(catalog.registerActionKind("reviews", reviewKind()))
        assert.include(defectOf(twice), "registered twice")
        assert.deepStrictEqual(
          (yield* currentSnapshot(catalog)).actionKinds.map((kind) => [kind.kind, kind.plugin]),
          [["review", "reviews"]],
        )
        // Once its owner is unloaded, the name is free.
        yield* Scope.close(scope, Exit.void)
        const freed = yield* tryRegister(catalog.registerActionKind("other", reviewKind()))
        assert.isTrue(Exit.isSuccess(freed))
      }),
    ),
  )

  it.live("unregisters everything a plugin registered when its scope closes", () =>
    withCatalog(() =>
      Effect.gen(function* () {
        const catalog = yield* Catalog
        const scope = yield* Scope.make()
        yield* Scope.provide(scope)(
          Effect.gen(function* () {
            yield* catalog.registerTargetKind("hello", thingKind())
            yield* catalog.registerActionKind("hello", reviewKind())
            yield* catalog.registerOperation("hello", readOperation())
            yield* catalog.publish("hello", "thing", Stream.make([{ id: "1" }]))
          }),
        )

        const loaded = yield* first(catalog.snapshot, (one) => one.launchables.length === 2)
        assert.deepStrictEqual(
          pluginKinds(loaded).map((kind) => [kind.kind, kind.plugin, kind.parses, kind.hasBranch]),
          [[THING, "hello", true, false]],
        )
        assert.deepStrictEqual(
          pluginKinds(loaded)[0]?.fields.map((field) => [field.name, field.builtin, field.lazy]),
          [
            ["label", true, false],
            ["title", true, false],
            ["url", true, false],
            ["name", true, false],
            ["branch", true, false],
            ["size", false, false],
            ["notes", false, true],
          ],
        )
        assert.deepStrictEqual(
          loaded.launchables.map((it) => it.subject),
          [
            { kind: "review", name: "deep" },
            { kind: "review", name: "quick" },
          ],
        )
        assert.strictEqual(loaded.operations.length, 1)
        yield* eventually(catalog.publishedOf(THING), (held) => held.length === 1)

        yield* Scope.close(scope, Exit.void)
        const unloaded = yield* currentSnapshot(catalog)
        assert.deepStrictEqual(
          [
            pluginKinds(unloaded).length,
            unloaded.actionKinds.length,
            unloaded.operations.length,
            unloaded.launchables.length,
          ],
          [0, 0, 0, 0],
        )
        assert.deepStrictEqual(yield* catalog.publishedOf(THING), [])

        // Unloaded, its names are free again: loading the plugin again registers them.
        const again = yield* Scope.make()
        yield* Scope.provide(again)(catalog.registerTargetKind("hello", thingKind()))
        assert.strictEqual(pluginKinds(yield* currentSnapshot(catalog)).length, 1)
        yield* Scope.close(again, Exit.void)
      }),
    ),
  )

  it.live("snapshots, looks up, resolves, reads and parses targets through their kind", () =>
    withCatalog(() =>
      Effect.gen(function* () {
        const catalog = yield* Catalog
        yield* catalog.registerTargetKind("hello", thingKind())

        const snapshot = yield* catalog.snapshotOf(THING, { id: "7" })
        assert.deepStrictEqual(
          [snapshot.ref, snapshot.label, snapshot.name, snapshot.values, snapshot.stages],
          [{ kind: THING, id: "7" }, "thing#7", "thing-7", { size: 3 }, ["open"]],
        )

        const [found, gone, unknown] = yield* catalog.lookup([
          { kind: THING, id: "7" },
          { kind: THING, id: "gone" },
          { kind: "nobody.thing", id: "1" },
        ])
        assert.strictEqual(found?._tag, "Found")
        assert.strictEqual(gone?._tag, "Gone")
        assert.strictEqual(
          unknown?._tag === "Gone" ? keyOf(unknown.reason) : null,
          "core.targets.unknownKind",
        )

        assert.strictEqual((yield* catalog.resolve({ kind: THING, id: "7" })).title, "Thing 7")
        const missing = yield* Effect.flip(catalog.resolve({ kind: THING, id: "gone" }))
        assert.strictEqual(missing._tag, "TargetMissing")

        const [notes, size] = yield* catalog.reads([
          { _tag: "Field", target: { kind: THING, id: "7" }, field: "notes" },
          { _tag: "Field", target: { kind: THING, id: "7" }, field: "size" },
        ])
        assert.deepStrictEqual(notes?.state, { _tag: "Done", value: "notes of 7" })
        assert.deepStrictEqual(size?.state, { _tag: "Done", value: 3 })
        assert.strictEqual(
          yield* catalog.readField({ kind: THING, id: "7" }, "notes"),
          "notes of 7",
        )
        assert.strictEqual(yield* catalog.readField({ kind: THING, id: "7" }, "title"), "Thing 7")
        assert.strictEqual(yield* catalog.readField({ kind: THING, id: "7" }, "size"), 3)

        const parsed = yield* catalog.parse("thing#42")
        assert.deepStrictEqual(
          parsed.map((it) => it.ref),
          [{ kind: THING, id: "42" }],
        )
        assert.deepStrictEqual(yield* catalog.parse("nothing"), [])
      }).pipe(Effect.scoped),
    ),
  )

  it.live("adds the person's views after the fixed ones, and tells the views of a target", () =>
    withCatalog(() =>
      Effect.gen(function* () {
        const catalog = yield* Catalog
        const added = yield* SubscriptionRef.make<ReadonlyArray<ViewInfo>>([
          { id: "backend", label: literal("Backend"), stages: ["open"] },
          // Taken by a fixed view: dropped.
          { id: "mine", label: literal("Again"), stages: [] },
        ])
        yield* catalog.registerTargetKind(
          "hello",
          thingKind("thing", {
            addedViews: SubscriptionRef.changes(added),
            viewsOf: (thing) => (thing.id === "7" ? ["mine", "backend"] : ["others"]),
          }),
        )
        const viewsNow = Effect.map(currentSnapshot(catalog), (snapshot) =>
          (pluginKinds(snapshot)[0]?.views ?? []).map((view) => [view.id, view.custom === true]),
        )
        assert.deepStrictEqual(yield* eventually(viewsNow, (views) => views.length === 3), [
          ["mine", false],
          ["others", false],
          ["backend", true],
        ])
        assert.deepStrictEqual((yield* catalog.snapshotOf(THING, { id: "7" })).views, [
          "mine",
          "backend",
        ])
        yield* SubscriptionRef.set(added, [])
        yield* eventually(viewsNow, (views) => views.length === 2)
      }).pipe(Effect.scoped),
    ),
  )

  it.live("reads the views, filters and groups of what is published again when they change", () =>
    withCatalog(() =>
      Effect.gen(function* () {
        const catalog = yield* Catalog
        // What the person's view, filter and group hold: the targets themselves never change.
        const views = yield* SubscriptionRef.make<ReadonlyArray<string>>(["7"])
        const filters = yield* SubscriptionRef.make<ReadonlyArray<string>>([])
        const groups = yield* SubscriptionRef.make<ReadonlyArray<string>>([])
        const now = { views: ["7"], filters: [] as Array<string>, groups: [] as Array<string> }
        const given = <A>(
          held: SubscriptionRef.SubscriptionRef<ReadonlyArray<string>>,
          what: keyof typeof now,
          made: A,
        ) =>
          SubscriptionRef.changes(held).pipe(
            Stream.map((ids) => {
              now[what] = [...ids]
              return [made]
            }),
          )
        yield* catalog.registerTargetKind(
          "hello",
          thingKind("thing", {
            addedViews: given(views, "views", {
              id: "backend",
              label: literal("Backend"),
              stages: ["open"],
            }),
            viewsOf: ({ id }) => (now.views.includes(id) ? ["backend"] : []),
            addedFilters: given(filters, "filters", { id: "late", label: literal("Late") }),
            filtersOf: ({ id }) => (now.filters.includes(id) ? ["late"] : []),
            groups: {
              label: literal("Box"),
              plural: literal("Boxes"),
              offered: given(groups, "groups", { id: "box", label: "Box" }),
              of: ({ id }) => (now.groups.includes(id) ? ["box"] : []),
            },
          }),
        )
        yield* catalog.publish("hello", "thing", Stream.make([{ id: "7" }, { id: "8" }]))
        const held = (what: "views" | "filters" | "groups") =>
          Effect.map(catalog.publishedOf(THING), (targets) =>
            targets.flatMap((one) => ((one[what]?.length ?? 0) > 0 ? [one.ref.id] : [])),
          )
        const holds = (what: "views" | "filters" | "groups", ids: ReadonlyArray<string>) =>
          Effect.map(
            eventually(held(what), (now) => now.join() === ids.join()),
            (now) => assert.deepStrictEqual(now, ids),
          )
        yield* holds("views", ["7"])

        yield* SubscriptionRef.set(views, ["7", "8"])
        yield* holds("views", ["7", "8"])
        yield* SubscriptionRef.set(filters, ["8"])
        yield* holds("filters", ["8"])
        yield* SubscriptionRef.set(groups, ["7"])
        yield* holds("groups", ["7"])
      }).pipe(Effect.scoped),
    ),
  )

  it.live("lists as a kind's events the kinds of event declared about its entity", () =>
    withCatalog((sources) =>
      Effect.gen(function* () {
        const catalog = yield* Catalog
        yield* catalog.registerTargetKind("hello", thingKind())
        const event = (name: string, entity?: string): EventKind => ({
          name,
          owner: "hello",
          label: literal(name),
          description: name,
          data: { record: {} },
          ...(entity === undefined ? {} : { entity }),
          version: 1,
        })
        yield* SubscriptionRef.set(sources.eventKinds, [
          event("hello.thing.closed", THING),
          event("hello.pinged"),
          event("other.thing.closed", "other.thing"),
        ])
        const kind = yield* first(
          catalog.snapshot,
          (snapshot) => (pluginKinds(snapshot)[0]?.events.length ?? 0) > 0,
        )
        assert.deepStrictEqual(
          pluginKinds(kind)[0]?.events.map((one) => one.name),
          ["hello.thing.closed"],
        )
      }).pipe(Effect.scoped),
    ),
  )

  it.live("publishes a kind of the store from its rows, the target named as its row", () =>
    withCatalog((sources) =>
      Effect.gen(function* () {
        const catalog = yield* Catalog
        yield* setRows(sources, "hello", "thing", [
          { id: 1, data: { open: true }, fetchedAt: 0 },
          { id: 2, data: { open: false }, fetchedAt: 0 },
          // Its entity says another id: not the row an event would name, left out.
          { id: 3, data: { open: true, id: "30" }, fetchedAt: 0 },
        ])
        yield* catalog.registerTargetKind(
          "hello",
          thingKind("thing", {
            store: {
              query: { kind: "thing" },
              entityOf: (row) =>
                row.data.open === true ? { id: String(row.data.id ?? row.id) } : null,
            },
          }),
        )
        const held = yield* eventually(catalog.publishedOf(THING), (all) => all.length > 0)
        assert.deepStrictEqual(
          held.map((one) => one.ref),
          [{ kind: THING, id: "1" }],
        )
        yield* setRows(sources, "hello", "thing", [
          { id: 1, data: { open: true }, fetchedAt: 1 },
          { id: 2, data: { open: true }, fetchedAt: 1 },
        ])
        const after = yield* eventually(catalog.publishedOf(THING), (all) => all.length === 2)
        assert.deepStrictEqual(
          after.map((one) => one.ref.id),
          ["1", "2"],
        )
        // Published by the core already: the plugin cannot publish it a second time.
        const twice = yield* tryRegister(catalog.publish("hello", "thing", Stream.make([])))
        assert.include(defectOf(twice), "published twice")
      }).pipe(Effect.scoped),
    ),
  )

  it.live("refuses a kind of the store named otherwise than its rows", () =>
    withCatalog(() =>
      Effect.gen(function* () {
        const catalog = yield* Catalog
        const exit = yield* tryRegister(
          catalog.registerTargetKind(
            "hello",
            thingKind("thing", { store: { query: { kind: "row" }, entityOf: () => null } }),
          ),
        )
        assert.include(defectOf(exit), "kind of its rows")
      }),
    ),
  )

  it.live("binds a plugin's facet to its id: local names in, whole names out", () =>
    withCatalog(() =>
      Effect.gen(function* () {
        const catalog = yield* Catalog
        const facet = catalogFacetOf(catalog, "hello", [])
        yield* facet.registerTargetKind(thingKind())
        yield* facet.registerOperation(readOperation())
        yield* facet.publish("thing", Stream.make([{ id: "5" }]))
        assert.deepStrictEqual((yield* facet.snapshot("thing", { id: "5" })).ref, {
          kind: THING,
          id: "5",
        })
        assert.strictEqual((yield* facet.resolve({ kind: THING, id: "5" })).label, "thing#5")
        assert.strictEqual(yield* facet.readField({ kind: THING, id: "5" }, "notes"), "notes of 5")
        const snapshot = yield* first(facet.changes, (one) => one.operations.length === 1)
        assert.deepStrictEqual(snapshot.operations[0]?.id, "hello.read")
        yield* eventually(catalog.publishedOf(THING), (held) => held.length === 1)
      }).pipe(Effect.scoped),
    ),
  )

  it.live("registers through a plugin's facet only the action kinds its manifest declares", () =>
    withCatalog(() =>
      Effect.gen(function* () {
        const catalog = yield* Catalog
        const undeclared = yield* tryRegister(
          catalogFacetOf(catalog, "reviews", ["other"]).registerActionKind(reviewKind()),
        )
        assert.include(defectOf(undeclared), 'does not declare it: list it in "actionKinds"')
        assert.deepStrictEqual((yield* currentSnapshot(catalog)).actionKinds, [])
        yield* catalogFacetOf(catalog, "reviews", ["review"]).registerActionKind(reviewKind())
        assert.deepStrictEqual(
          (yield* currentSnapshot(catalog)).actionKinds.map((kind) => [kind.kind, kind.plugin]),
          [["review", "reviews"]],
        )
      }).pipe(Effect.scoped),
    ),
  )

  it.live("holds apart the actions a kind does not list, planned by their subject", () =>
    withCatalog(() =>
      Effect.gen(function* () {
        const catalog = yield* Catalog
        const planner = yield* Planner
        const trying = yield* SubscriptionRef.make<ReadonlyArray<ActionDef>>([])
        const kind = reviewKind()
        const [deep] = Option.getOrThrow(yield* Stream.runHead(kind.definitions))
        if (deep === undefined) return assert.fail("no definition")
        yield* catalog.registerActionKind("reviews", {
          ...kind,
          unlisted: SubscriptionRef.changes(trying),
        })
        const draft: ActionDef = {
          ...deep,
          name: "draft",
          bindings: [{ kind: "nobody.thing" }],
        }
        yield* SubscriptionRef.set(trying, [draft])
        const held = yield* first(catalog.snapshot, (one) => one.unlisted.length === 1)
        assert.notInclude(
          held.launchables.map((one) => one.subject.name),
          "draft",
        )
        assert.deepStrictEqual(held.unlisted[0]?.subject, { kind: "review", name: "draft" })
        // The same checks as a listed one's: a kind nobody has is said.
        assert.isAbove(held.unlisted[0]?.issues.length ?? 0, 0)

        const request = {
          subject: { kind: "review", name: "draft" },
          targets: {},
          inputs: {},
          workspace: null,
          seen: "",
        }
        const prepared = yield* planner.prepare(request)
        assert.isTrue(prepared.unlisted)
        assert.deepStrictEqual(prepared.launchable?.subject, request.subject)

        yield* SubscriptionRef.set(trying, [])
        yield* first(catalog.snapshot, (one) => one.unlisted.length === 0)
        assert.isNull((yield* planner.prepare(request)).launchable)
      }).pipe(Effect.scoped),
    ),
  )

  it.live("plans a known action, and refuses a subject it does not hold", () =>
    withCatalog(() =>
      Effect.gen(function* () {
        const catalog = yield* Catalog
        const planner = yield* Planner
        yield* catalog.registerActionKind("reviews", reviewKind())
        yield* first(catalog.snapshot, (snapshot) => snapshot.launchables.length === 2)

        const request = { targets: {}, inputs: {}, workspace: null, seen: "" }
        const known = yield* planner.plan({ ...request, subject: { kind: "review", name: "deep" } })
        assert.isFalse(known.needs.some((need) => need._tag === "Issues"))
        const unknown = yield* planner.plan({
          ...request,
          subject: { kind: "review", name: "nothing" },
        })
        assert.deepStrictEqual(unknown.needs, [
          { _tag: "Issues", issues: [{ code: "core.launch.unknownAction" }] },
        ])
        const gone = yield* planner.plan({
          ...request,
          subject: { kind: "review", name: "deep" },
          targets: { target: [{ kind: "nobody.thing", id: "1" }] },
        })
        assert.deepStrictEqual(
          gone.needs.map((need) => need._tag),
          ["TargetGone"],
        )
        const kindOf = yield* Effect.flip(catalog.kindOf({ kind: "nobody", name: "x" }))
        assert.strictEqual(keyOf(kindOf.message), "core.launch.unknownSubject")
        assert.strictEqual((yield* catalog.kindOf({ kind: "review", name: "deep" })).kind, "review")
      }).pipe(Effect.scoped),
    ),
  )

  it.live("asks each kind to read its targets again after a run", () =>
    withCatalog(() =>
      Effect.gen(function* () {
        const catalog = yield* Catalog
        const asked: Array<ReadonlyArray<string>> = []
        yield* catalog.registerTargetKind(
          "hello",
          thingKind("thing", {
            refresh: (ids) => Effect.sync(() => void asked.push(ids)),
          }),
        )
        yield* catalog.refresh([
          { kind: THING, id: "1" },
          { kind: "nobody.thing", id: "2" },
          { kind: THING, id: "3" },
        ])
        assert.deepStrictEqual(asked, [["1", "3"]])
      }).pipe(Effect.scoped),
    ),
  )
})
