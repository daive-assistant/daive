import { assert, describe, it } from "@effect/vitest"
import { Effect, FileSystem, Layer, Option, Schema, type Scope, Stream } from "effect"
import {
  type FilterGrammar,
  isTextKey,
  literal,
  type Refused,
  type Text,
} from "../contracts/index.ts"
import { type FileSpec, type JsonFile, PluginFiles } from "./Files.ts"
import { memoryFilesLayer } from "./fixtures/memoryFiles.ts"
import { PluginContext } from "./index.ts"
import {
  camelCaseOf,
  filterInfoOf,
  idFromName,
  MAX_FILTER_NAME,
  makeNamedFilters,
  type NamedFilters,
} from "./NamedFilters.ts"

/**
 * A plugin's files held in memory, as the JSON text a disk would keep: opening a name again reads
 * what was last written, as after a restart, and a text that does not decode reads as `empty`.
 */
const memoryFiles = (texts = new Map<string, string>()) => {
  const open = <A, I>(name: string, spec: FileSpec<A, I>): JsonFile<A> => {
    const json = Schema.fromJsonString(spec.schema)
    const encode = Schema.encodeSync(json)
    let value = Option.getOrElse(
      Schema.decodeUnknownOption(json)(texts.get(name) ?? ""),
      () => spec.empty,
    )
    const write = (next: A) =>
      Effect.sync(() => {
        value = next
        texts.set(name, encode(next))
      })
    return {
      path: name,
      read: Effect.sync(() => value),
      write,
      update: (f) =>
        Effect.suspend(() => {
          const next = f(value)
          return Effect.as(write(next), next)
        }),
    }
  }
  return {
    texts,
    layer: Layer.succeed(
      PluginFiles,
      PluginFiles.of({
        file: (name, spec) => Effect.sync(() => open(name, spec)),
        remove: (name) => Effect.sync(() => void texts.delete(name)),
      }),
    ),
  }
}

const grammar: FilterGrammar = {
  fields: [
    { name: "label", type: "label" },
    { name: "draft", type: "flag" },
  ],
}

const Made = Schema.Struct({ id: Schema.String, name: Schema.String, filter: Schema.String })

const make = makeNamedFilters({
  grammar,
  file: "filters.json",
  item: Made,
  prefix: "f",
  reserved: ["f3"],
  max: 2,
  refused: { name: literal("name"), missing: literal("missing"), tooMany: literal("tooMany") },
})

const said = (refused: Refused): string => {
  const message: Text = refused.message
  return isTextKey(message) ? message.key : message.literal
}

describe("makeNamedFilters", () => {
  it.effect("saves in its text form, says which a thing passes, and refuses with why", () =>
    Effect.gen(function* () {
      const filters = yield* make
      const made = yield* filters.save({ id: null, name: " Backend ", filter: "label:backend" })
      assert.deepStrictEqual(made, { id: "f1", name: "Backend", filter: "label:backend" })
      yield* filters.save({ id: null, name: "Ready", filter: "-draft" })
      assert.deepStrictEqual(
        filters.current().map((one) => one.made.filter),
        ["label:backend", "NOT draft"],
      )
      assert.deepStrictEqual(filters.idsOf({ label: ["backend"], draft: false }, null), [
        "f1",
        "f2",
      ])
      assert.deepStrictEqual(filters.idsOf({ label: [], draft: true }, null), [])
      assert.strictEqual(
        said(yield* Effect.flip(filters.save({ id: null, name: "x", filter: "" }))),
        "tooMany",
      )
      assert.strictEqual(
        said(yield* Effect.flip(filters.save({ id: "f1", name: "", filter: "" }))),
        "name",
      )
      assert.strictEqual(
        said(yield* Effect.flip(filters.save({ id: "f1", name: "x", filter: "label:" }))),
        "core.filters.error.noValue",
      )
      assert.strictEqual(
        said(yield* Effect.flip(filters.save({ id: "f9", name: "x", filter: "" }))),
        "missing",
      )
    }).pipe(Effect.provide(memoryFiles().layer)),
  )

  it.effect("changes one in its place, cuts a long name, and tells each change", () =>
    Effect.gen(function* () {
      const filters = yield* make
      yield* filters.save({ id: null, name: "One", filter: "" })
      yield* filters.save({ id: null, name: "Two", filter: "draft" })
      const changed = yield* filters.save({ id: "f1", name: "n".repeat(80), filter: "label:a" })
      assert.strictEqual(changed.name.length, MAX_FILTER_NAME)
      assert.deepStrictEqual(
        filters.current().map((one) => [one.made.id, one.made.filter]),
        [
          ["f1", "label:a"],
          ["f2", "draft"],
        ],
      )
      const told = yield* Stream.runHead(filters.changes)
      assert.deepStrictEqual(
        Option.getOrThrow(told).map((one) => one.made.id),
        ["f1", "f2"],
      )
      assert.deepStrictEqual(filterInfoOf({ id: "f2", name: "Two", filter: "draft" }), {
        id: "f2",
        label: literal("Two"),
      })
    }).pipe(Effect.provide(memoryFiles().layer)),
  )

  it.effect("never gives an id twice, even after a restart, nor a reserved one", () => {
    const files = memoryFiles()
    return Effect.gen(function* () {
      const first = yield* make
      yield* first.save({ id: null, name: "One", filter: "" })
      yield* first.remove("f1")
      assert.strictEqual(said(yield* Effect.flip(first.remove("f1"))), "missing")
      const again = yield* make
      assert.deepStrictEqual(again.current(), [])
      assert.strictEqual((yield* again.save({ id: null, name: "Two", filter: "" })).id, "f2")
      // f3 is reserved: the count goes past it.
      assert.strictEqual((yield* again.save({ id: null, name: "Three", filter: "" })).id, "f4")
      assert.deepStrictEqual(JSON.parse(files.texts.get("filters.json") ?? ""), {
        version: 1,
        next: 5,
        items: [
          { id: "f2", name: "Two", filter: "" },
          { id: "f4", name: "Three", filter: "" },
        ],
      })
    }).pipe(Effect.provide(files.layer))
  })

  it.effect("gives two saves at once two ids", () =>
    Effect.gen(function* () {
      const filters = yield* make
      const both = yield* Effect.all(
        [
          filters.save({ id: null, name: "One", filter: "" }),
          filters.save({ id: null, name: "Two", filter: "" }),
        ],
        { concurrency: "unbounded" },
      )
      assert.deepStrictEqual(both.map((one) => one.id).sort(), ["f1", "f2"])
      assert.strictEqual(filters.current().length, 2)
    }).pipe(Effect.provide(memoryFiles().layer)),
  )

  it.effect("leaves out one whose conditions no longer read, until the next save drops it", () => {
    const files = memoryFiles(
      new Map([
        [
          "filters.json",
          JSON.stringify({
            version: 1,
            next: 3,
            items: [
              { id: "f1", name: "Old", filter: "colour:red" },
              { id: "f2", name: "Ready", filter: "NOT draft" },
            ],
          }),
        ],
      ]),
    )
    return Effect.gen(function* () {
      const filters = yield* make
      assert.deepStrictEqual(
        filters.current().map((one) => one.made.id),
        ["f2"],
      )
      assert.strictEqual(
        said(yield* Effect.flip(filters.save({ id: "f1", name: "Old", filter: "" }))),
        "missing",
      )
      yield* filters.save({ id: "f2", name: "Ready", filter: "draft" })
      assert.deepStrictEqual(JSON.parse(files.texts.get("filters.json") ?? ""), {
        version: 1,
        next: 3,
        items: [{ id: "f2", name: "Ready", filter: "draft" }],
      })
    }).pipe(Effect.provide(files.layer))
  })

  it.effect("reads a file that does not decode as none", () =>
    Effect.gen(function* () {
      const filters = yield* make
      assert.deepStrictEqual(filters.current(), [])
      assert.strictEqual((yield* filters.save({ id: null, name: "One", filter: "" })).id, "f1")
    }).pipe(Effect.provide(memoryFiles(new Map([["filters.json", "{ not json"]])).layer)),
  )
})

describe("idFromName", () => {
  it("is the name in camelCase", () => {
    assert.strictEqual(camelCaseOf("This cycle"), "thisCycle")
    assert.strictEqual(idFromName("This cycle", []), "thisCycle")
    assert.strictEqual(idFromName("  ready   FOR review ", []), "readyForReview")
    assert.strictEqual(idFromName("Prêt à relire", []), "pretARelire")
    assert.strictEqual(idFromName("ENG: v2", []), "engV2")
  })

  it("starts with a letter, and gives one when the name gives none", () => {
    assert.strictEqual(idFromName("2024 plan", [], [], "view"), "view2024Plan")
    assert.strictEqual(idFromName("???", [], [], "view"), "view")
    assert.strictEqual(idFromName("", []), "item")
    assert.isTrue(/^[a-z][A-Za-z0-9]{0,39}$/.test(idFromName("Ça, c'est 100% à moi !", [])))
  })

  it("follows a collision with 2, 3, and never gives a reserved id", () => {
    assert.strictEqual(idFromName("This cycle", ["thisCycle"]), "thisCycle2")
    assert.strictEqual(idFromName("This cycle", ["thisCycle", "thisCycle2"]), "thisCycle3")
    // A file system may not tell `thisCycle` from `thiscycle`.
    assert.strictEqual(idFromName("This cycle", ["THISCYCLE"]), "thisCycle2")
    assert.strictEqual(idFromName("Mine", [], ["mine"]), "mine2")
  })

  it("fits 40 characters, the suffix included", () => {
    const long = "x".repeat(60)
    const first = idFromName(long, [])
    assert.strictEqual(first.length, 40)
    const second = idFromName(long, [first])
    assert.strictEqual(second.length, 40)
    assert.strictEqual(second.endsWith("2"), true)
    assert.notStrictEqual(second, first)
  })
})

const idsOfNow = (filters: NamedFilters) => filters.current().map((one) => one.made.id)

/** The views of a plugin whose authored folder is `<project>/linear`, on a temporary folder. */
const withViews = <A, E>(
  body: (
    filters: NamedFilters,
    folder: string,
  ) => Effect.Effect<A, E, FileSystem.FileSystem | Scope.Scope>,
) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const root = "/project"
    yield* fs.makeDirectory(root)
    const context = {
      authoredDirectory: `${root}/linear`,
      dataDirectory: `${root}/.daive/linear`,
      directory: root,
    } as unknown as PluginContext["Service"]
    const filters = yield* makeNamedFilters({
      grammar,
      folder: "views",
      authored: true,
      reserved: ["mine"],
      fallback: "view",
      max: 3,
      refused: { name: literal("name"), missing: literal("missing"), tooMany: literal("tooMany") },
    }).pipe(Effect.provide(Layer.succeed(PluginContext, context)))
    return yield* body(filters, `${root}/linear/views`)
  }).pipe(Effect.provide(memoryFilesLayer))

describe("makeNamedFilters, one file each in a folder", () => {
  it.live("keeps a view as its own file, its id from its name, with no counter", () =>
    withViews((views, folder) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        assert.isFalse(yield* fs.exists(folder))
        const made = yield* views.save({ id: null, name: " This cycle ", filter: "label:backend" })
        assert.deepStrictEqual(made, {
          id: "thisCycle",
          name: "This cycle",
          filter: "label:backend",
        })
        assert.deepStrictEqual(JSON.parse(yield* fs.readFileString(`${folder}/thisCycle.json`)), {
          version: 1,
          name: "This cycle",
          filter: "label:backend",
        })
        const again = yield* views.save({ id: null, name: "This cycle", filter: "-draft" })
        assert.strictEqual(again.id, "thisCycle2")
        assert.deepStrictEqual(yield* fs.readDirectory(folder), [
          "thisCycle.json",
          "thisCycle2.json",
        ])
        // Read at once, the filter in its text form.
        assert.deepStrictEqual(
          views.current().map((one) => one.made.filter),
          ["label:backend", "NOT draft"],
        )
        assert.deepStrictEqual(views.idsOf({ label: ["backend"], draft: true }, null), [
          "thisCycle",
        ])
        assert.deepStrictEqual(views.idsOf({ label: [], draft: false }, null), ["thisCycle2"])
      }),
    ),
  )

  it.live("renames a view without changing its id, and removes it with its file", () =>
    withViews((views, folder) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const first = yield* views.save({ id: null, name: "Old name", filter: "" })
        const renamed = yield* views.save({ id: first.id, name: "Brand new", filter: "draft" })
        assert.deepStrictEqual(renamed, { id: "oldName", name: "Brand new", filter: "draft" })
        assert.deepStrictEqual(yield* fs.readDirectory(folder), ["oldName.json"])
        // A new one with the old name is not mistaken for it.
        assert.strictEqual(
          (yield* views.save({ id: null, name: "Old name", filter: "" })).id,
          "oldName2",
        )
        yield* views.remove("oldName")
        assert.deepStrictEqual(idsOfNow(views), ["oldName2"])
        assert.isFalse(yield* fs.exists(`${folder}/oldName.json`))
        assert.strictEqual(said(yield* Effect.flip(views.remove("oldName"))), "missing")
      }),
    ),
  )

  it.live("never gives a reserved id, and refuses with why", () =>
    withViews((views) =>
      Effect.gen(function* () {
        assert.strictEqual((yield* views.save({ id: null, name: "Mine", filter: "" })).id, "mine2")
        assert.strictEqual(
          said(yield* Effect.flip(views.save({ id: null, name: " ", filter: "" }))),
          "name",
        )
        assert.strictEqual(
          said(yield* Effect.flip(views.save({ id: null, name: "x", filter: "label:" }))),
          "core.filters.error.noValue",
        )
        assert.strictEqual(
          said(yield* Effect.flip(views.save({ id: "nope", name: "x", filter: "" }))),
          "missing",
        )
        assert.strictEqual(
          said(yield* Effect.flip(views.save({ id: "mine", name: "x", filter: "" }))),
          "missing",
        )
        yield* views.save({ id: null, name: "Two", filter: "" })
        yield* views.save({ id: null, name: "Three", filter: "" })
        assert.strictEqual(
          said(yield* Effect.flip(views.save({ id: null, name: "Four", filter: "" }))),
          "tooMany",
        )
      }),
    ),
  )

  it.live("gives two saves at once two ids", () =>
    withViews((views) =>
      Effect.gen(function* () {
        const both = yield* Effect.all(
          [
            views.save({ id: null, name: "Same", filter: "" }),
            views.save({ id: null, name: "Same", filter: "" }),
          ],
          { concurrency: "unbounded" },
        )
        assert.deepStrictEqual(both.map((one) => one.id).sort(), ["same", "same2"])
      }),
    ),
  )

  it.live("reads two files added by hand, and says so on change", () =>
    withViews((views, folder) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        yield* fs.makeDirectory(folder, { recursive: true })
        yield* fs.writeFileString(
          `${folder}/readyForReview.json`,
          '{ "version": 1, "name": "Ready for review", "filter": "NOT draft" }',
        )
        yield* fs.writeFileString(
          `${folder}/backend.json`,
          '{ "version": 1, "name": "Backend", "filter": "label:backend" }',
        )
        const told = yield* views.changes.pipe(
          Stream.filter((all) => all.length === 2),
          Stream.runHead,
          Effect.timeout("5 seconds"),
          Effect.map(Option.getOrThrow),
        )
        assert.deepStrictEqual(
          told.map((one) => [one.made.id, one.made.name]),
          [
            ["backend", "Backend"],
            ["readyForReview", "Ready for review"],
          ],
        )
        assert.deepStrictEqual(views.idsOf({ label: ["backend"], draft: true }, null), ["backend"])
        // The name of a file is taken: a new view of the same name goes past it.
        assert.strictEqual(
          (yield* views.save({ id: null, name: "Ready for review", filter: "" })).id,
          "readyForReview2",
        )
      }),
    ),
  )

  it.live(
    "names a file it cannot read, never rewrites nor removes it, and goes on with the rest",
    () =>
      withViews((views, folder) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem
          yield* fs.makeDirectory(folder, { recursive: true })
          const bad = {
            "badJson.json": "{ not json",
            "newer.json": '{ "version": 2, "name": "Newer", "filter": "" }',
            "badFilter.json": '{ "version": 1, "name": "Bad filter", "filter": "colour:red" }',
            "noName.json": '{ "version": 1, "name": "  ", "filter": "" }',
            "Not An Id.json": '{ "version": 1, "name": "Not an id", "filter": "" }',
          }
          for (const [name, text] of Object.entries(bad)) {
            yield* fs.writeFileString(`${folder}/${name}`, text)
          }
          yield* fs.writeFileString(
            `${folder}/fine.json`,
            '{ "version": 1, "name": "Fine", "filter": "draft" }',
          )
          // A save reads the folder again, so the files added by hand are seen.
          const made = yield* views.save({ id: null, name: "Bad filter", filter: "" })
          assert.strictEqual(made.id, "badFilter2")
          assert.deepStrictEqual(idsOfNow(views), ["badFilter2", "fine"])
          assert.deepStrictEqual(
            views.currentUnreadable().map((one) => one.id),
            ["Not An Id", "badFilter", "badJson", "newer", "noName"],
          )
          assert.isTrue(
            views.currentUnreadable().every((one) => one.file === `${folder}/${one.id}.json`),
          )
          const told = yield* Stream.runHead(views.unreadable)
          assert.strictEqual(Option.getOrThrow(told).length, 5)
          // Not saved over, not removed, and it is not there for a save by its id.
          for (const id of ["badJson", "newer", "badFilter", "noName", "Not An Id"]) {
            assert.strictEqual(said(yield* Effect.flip(views.remove(id))), "missing")
            assert.strictEqual(
              said(yield* Effect.flip(views.save({ id, name: "Mine", filter: "" }))),
              "missing",
            )
          }
          for (const [name, text] of Object.entries(bad)) {
            assert.strictEqual(yield* fs.readFileString(`${folder}/${name}`), text)
          }
        }),
      ),
  )

  it.live("leaves the one-file mode to the plugin that keeps it: no unreadable file there", () =>
    Effect.gen(function* () {
      const filters = yield* make
      assert.deepStrictEqual(filters.currentUnreadable(), [])
      assert.deepStrictEqual(Option.getOrThrow(yield* Stream.runHead(filters.unreadable)), [])
    }).pipe(Effect.provide(memoryFiles(new Map([["filters.json", "{ not json"]])).layer)),
  )
})
