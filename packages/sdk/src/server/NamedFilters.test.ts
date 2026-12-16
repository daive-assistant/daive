import { assert, describe, it } from "@effect/vitest"
import { Effect, Layer, Option, Schema, Stream } from "effect"
import {
  type FilterGrammar,
  isTextKey,
  literal,
  type Refused,
  type Text,
} from "../contracts/index.ts"
import { type FileSpec, type JsonFile, PluginFiles } from "./Files.ts"
import { filterInfoOf, MAX_FILTER_NAME, makeNamedFilters } from "./NamedFilters.ts"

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
