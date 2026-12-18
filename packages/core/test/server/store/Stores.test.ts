import { existsSync, statSync } from "node:fs"
import { join } from "node:path"
import { isTextKey, literal, Refused, type Text } from "@daive/sdk/contracts"
import { defineStore, ref, type StoreSpec } from "@daive/sdk/plugin"
import type { Batch, Row } from "@daive/sdk/server"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import {
  Cause,
  Effect,
  Exit,
  Fiber,
  FileSystem,
  Layer,
  Option,
  Redacted,
  Ref,
  Schema,
  type Scope,
  Stream,
} from "effect"
import { Home, REDACTED_MARK, Redactor } from "../../../src/server/platform/index.ts"
import {
  NodeSqlite,
  STORE_FILE,
  STORE_FOLDER,
  StoreDatabase,
  Stores,
  WATCH_SETTLE_MS,
} from "../../../src/server/store/index.ts"

const FORGE = defineStore({
  kinds: {
    project: { id: "number", fields: { path: "string" }, indexes: ["path"] },
    merge_request: {
      id: "string",
      fields: { project: ref("project"), state: "string", draft: "boolean", labels: "string[]" },
      indexes: ["project", "state"],
      lazy: ["commits"],
    },
    pipeline: {
      id: "number",
      fields: { mergeRequest: ref("merge_request", { owner: true }), status: "string" },
      lazy: ["jobs"],
    },
  },
  sources: {
    mine: { label: literal("Mine"), kinds: ["merge_request", "project"] },
    view: { label: literal("View"), kinds: ["merge_request", "project"] },
  },
})

const NOTES = defineStore({
  kinds: { note: { id: "string", fields: { state: "string" }, indexes: ["state"] } },
  sources: { all: { label: literal("All"), kinds: ["note"] } },
})

const storesAt = (directory: string) =>
  Stores.layer.pipe(
    Layer.provideMerge(NodeSqlite),
    Layer.provideMerge(Redactor.layer),
    Layer.provideMerge(Home.layerAt(directory)),
  )

type Needs = Stores | Redactor | StoreDatabase | Scope.Scope

/** One run of a server on the home at `directory`: what it declared is gone when it ends. */
const runAt = <A, E>(directory: string, body: Effect.Effect<A, E, Needs>) =>
  body.pipe(Effect.provide(storesAt(directory)), Effect.scoped)

const temporary = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem
  return yield* fs.makeTempDirectoryScoped({ prefix: "daive-stores-" })
})

/** One run on a home of its own, with the store of `forge` declared. */
const withForge = <A, E>(body: (stores: Stores["Service"]) => Effect.Effect<A, E, Needs>) =>
  Effect.gen(function* () {
    const directory = yield* temporary
    return yield* runAt(
      directory,
      Effect.gen(function* () {
        const stores = yield* Stores
        yield* stores.declare("forge", FORGE)
        yield* stores.open("forge", "mine", "me", { username: "me" })
        return yield* body(stores)
      }),
    )
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer))

/** Writes a read of the instance `forge.mine:me`, or of another one. */
const write = (stores: Stores["Service"], batch: Batch, source = "mine", key = "me") =>
  Effect.map(stores.apply("forge", source, key, batch), Option.getOrThrow)

const mr = (id: string, data: Record<string, unknown> = {}) => ({
  id,
  data: { state: "opened", draft: false, labels: [], project: 7, ...data },
})

const ids = (rows: ReadonlyArray<Row>) => rows.map((row) => row.id).sort()

const keyOf = (text: Text) => (isTextKey(text) ? text.key : null)

/** The key of the sentence an effect died with: a bug of the plugin is told in one. */
const diedWith = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.map(Effect.exit(effect), (exit) => {
    if (Exit.isSuccess(exit)) return null
    const defect = Cause.squash(exit.cause)
    return Schema.is(Refused)(defect) ? keyOf(defect.message) : String(defect)
  })

describe("Stores, declaring", () => {
  it.live("refuses a declaration that is not one, with every reason", () =>
    Effect.gen(function* () {
      const directory = yield* temporary
      yield* runAt(
        directory,
        Effect.gen(function* () {
          const stores = yield* Stores
          const broken: StoreSpec = {
            kinds: { Note: { id: "string", fields: { thread: ref("thread") } } },
            sources: {},
          }
          const refused = yield* Effect.flip(stores.declare("notes", broken))
          assert.strictEqual(keyOf(refused.message), "core.store.declaration.name")
          assert.deepStrictEqual(
            refused.issues?.map((issue) => issue.code),
            ["core.store.declaration.name", "core.store.declaration.unknownRef"],
          )
          // Nothing was declared: its kinds are unknown, and it has no store to empty.
          assert.strictEqual(
            yield* diedWith(stores.rows("notes", { kind: "Note" })),
            "core.store.undeclaredKind",
          )
          assert.strictEqual(
            keyOf((yield* Effect.flip(stores.empty("notes"))).message),
            "core.store.unknownStore",
          )
          assert.deepStrictEqual(yield* stores.info, [])
        }),
      )
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )

  it.live("keeps the rows across runs, and empties one store when its declaration changed", () =>
    Effect.gen(function* () {
      const directory = yield* temporary
      const indexes = Effect.gen(function* () {
        const { database } = yield* StoreDatabase
        return database
          .all<{ name: string }>(
            "SELECT name FROM sqlite_master WHERE type = 'index' AND name LIKE 'ix/%' ORDER BY name",
          )
          .map((row) => row.name)
      })

      yield* runAt(
        directory,
        Effect.gen(function* () {
          const stores = yield* Stores
          yield* stores.declare("forge", FORGE)
          yield* stores.declare("notes", NOTES)
          assert.match((yield* diedWith(stores.declare("notes", NOTES))) ?? "", /twice/)
          const opened = yield* stores.open("forge", "mine", "me", { username: "me" })
          assert.deepStrictEqual(opened, {
            first: true,
            readAt: null,
            failingSince: null,
            message: null,
            rows: 0,
          })
          yield* stores.open("notes", "all", "all", null)
          yield* write(stores, { full: true, rows: { merge_request: [mr("a")] } })
          yield* stores.apply("notes", "all", "all", {
            full: true,
            rows: { note: [{ id: "n", data: { state: "open" } }] },
          })
          assert.deepStrictEqual(yield* indexes, [
            "ix/forge/merge_request/project",
            "ix/forge/merge_request/state",
            "ix/forge/project/path",
            "ix/notes/note/state",
          ])
        }),
      )

      // The same declarations: everything is as the run before left it.
      yield* runAt(
        directory,
        Effect.gen(function* () {
          const stores = yield* Stores
          yield* stores.declare("forge", FORGE)
          yield* stores.declare("notes", NOTES)
          assert.deepStrictEqual(ids(yield* stores.rows("forge", { kind: "merge_request" })), ["a"])
          const again = yield* stores.open("forge", "mine", "me", { username: "me" })
          assert.deepStrictEqual([again.first, again.rows], [false, 1])
          assert.isNotNull(again.readAt)
        }),
      )

      // Another declaration of `forge`: its rows, its indexes and where its instances stood go.
      yield* runAt(
        directory,
        Effect.gen(function* () {
          const stores = yield* Stores
          yield* stores.declare("forge", {
            ...FORGE,
            kinds: {
              ...FORGE.kinds,
              merge_request: { ...FORGE.kinds.merge_request, indexes: ["state"] },
            },
          })
          yield* stores.declare("notes", NOTES)
          assert.deepStrictEqual(yield* stores.rows("forge", { kind: "merge_request" }), [])
          assert.isNull(yield* stores.instance("forge", "mine", "me"))
          assert.isTrue((yield* stores.open("forge", "mine", "me", { username: "me" })).first)
          assert.deepStrictEqual(yield* indexes, [
            "ix/forge/merge_request/state",
            "ix/forge/project/path",
            "ix/notes/note/state",
          ])
          // Its neighbour kept everything.
          assert.deepStrictEqual(ids(yield* stores.rows("notes", { kind: "note" })), ["n"])
          assert.isFalse((yield* stores.open("notes", "all", "all", null)).first)
        }),
      )
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )

  it.live("says what each declared store holds", () =>
    withForge((stores) =>
      Effect.gen(function* () {
        yield* stores.declare("notes", NOTES)
        yield* write(stores, {
          full: true,
          rows: {
            merge_request: [
              { ...mr("a"), children: { pipeline: [{ id: 1, data: { status: "failed" } }] } },
              mr("b"),
            ],
            project: [{ id: 7, data: { path: "group/app" } }],
          },
        })
        const [forge, notes] = yield* stores.info
        assert.deepStrictEqual(forge?.kinds, [
          { kind: "project", rows: 1 },
          { kind: "merge_request", rows: 2 },
          { kind: "pipeline", rows: 1 },
        ])
        assert.isAbove(forge?.bytes ?? 0, 0)
        assert.deepStrictEqual(notes, {
          owner: "notes",
          kinds: [{ kind: "note", rows: 0 }],
          bytes: 0,
        })
      }),
    ),
  )
})

describe("Stores, writing", () => {
  it.live("writes a full read, says what it changed, and lets what it no longer gives leave", () =>
    withForge((stores) =>
      Effect.gen(function* () {
        const first = yield* write(stores, {
          full: true,
          rows: {
            merge_request: [mr("a"), mr("b")],
            project: [{ id: 7, data: { path: "group/app" } }],
          },
        })
        assert.deepStrictEqual([first.first, first.rows], [true, 2])
        assert.deepStrictEqual(ids(first.kinds.merge_request?.added ?? []), ["a", "b"])
        assert.deepStrictEqual(ids(first.kinds.project?.added ?? []), [7])

        const second = yield* write(stores, {
          full: true,
          rows: {
            merge_request: [mr("a", { state: "merged" }), mr("c")],
            project: [{ id: 7, kept: true }],
          },
        })
        assert.deepStrictEqual([second.first, second.rows], [false, 2])
        const changes = second.kinds.merge_request
        assert.deepStrictEqual(ids(changes?.added ?? []), ["c"])
        assert.deepStrictEqual(
          changes?.changed.map((change) => [change.before.data.state, change.after.data.state]),
          [["opened", "merged"]],
        )
        assert.deepStrictEqual(
          changes?.gone.map((gone) => [gone.row.id, gone.deleted]),
          [["b", true]],
        )
        assert.deepStrictEqual(second.kinds.project, { added: [], changed: [], gone: [] })
        assert.deepStrictEqual(ids(yield* stores.rows("forge", { kind: "merge_request" })), [
          "a",
          "c",
        ])
        assert.isTrue(Option.isNone(yield* stores.get("forge", "merge_request", "b")))
        const state = yield* stores.instance("forge", "mine", "me")
        // Its merge requests: the project they name is not counted.
        assert.deepStrictEqual([state?.first, state?.rows], [false, 2])
      }),
    ),
  )

  it.live("only adds and changes in a partial read, and lets the rows it names leave", () =>
    withForge((stores) =>
      Effect.gen(function* () {
        yield* write(stores, { full: true, rows: { merge_request: [mr("a"), mr("b"), mr("c")] } })
        const partial = yield* write(stores, {
          full: false,
          rows: { merge_request: [mr("d")] },
          gone: { merge_request: ["b"] },
        })
        assert.deepStrictEqual(ids(partial.kinds.merge_request?.added ?? []), ["d"])
        assert.deepStrictEqual(
          partial.kinds.merge_request?.gone.map((gone) => gone.row.id),
          ["b"],
        )
        assert.deepStrictEqual(ids(yield* stores.known("forge", "mine", "me", "merge_request")), [
          "a",
          "c",
          "d",
        ])
      }),
    ),
  )

  it.live("moves only `fetchedAt` for a row read again as it was, or kept", () =>
    withForge((stores) =>
      Effect.gen(function* () {
        yield* write(stores, { full: true, rows: { merge_request: [mr("a"), mr("b")] } })
        const before = Option.getOrThrow(yield* stores.get("forge", "merge_request", "b"))
        yield* Effect.sleep(5)
        const again = yield* write(stores, {
          full: true,
          rows: { merge_request: [mr("a"), { id: "b", kept: true }] },
        })
        assert.deepStrictEqual(again.kinds.merge_request, { added: [], changed: [], gone: [] })
        const after = Option.getOrThrow(yield* stores.get("forge", "merge_request", "b"))
        assert.deepStrictEqual(after.data, before.data)
        assert.isAbove(after.fetchedAt, before.fetchedAt)
        const a = Option.getOrThrow(yield* stores.get("forge", "merge_request", "a"))
        assert.strictEqual(a.fetchedAt, after.fetchedAt)
      }),
    ),
  )

  it.live(
    "keeps a row another instance holds when one lets it go, and deletes it with the last",
    () =>
      withForge((stores) =>
        Effect.gen(function* () {
          yield* stores.open("forge", "view", "v1", { filter: "mine" })
          yield* write(stores, { full: true, rows: { merge_request: [mr("a"), mr("b")] } })
          const joined = yield* write(
            stores,
            { full: true, rows: { merge_request: [mr("a")] } },
            "view",
            "v1",
          )
          // Held by `mine` already and read as it was: new to the view all the same.
          assert.deepStrictEqual(ids(joined.kinds.merge_request?.added ?? []), ["a"])
          assert.deepStrictEqual(
            ids(
              yield* stores.rows("forge", {
                kind: "merge_request",
                source: { name: "view", key: "v1" },
              }),
            ),
            ["a"],
          )

          const left = yield* write(stores, { full: true, rows: { merge_request: [] } })
          assert.deepStrictEqual(
            left.kinds.merge_request?.gone.map((gone) => [gone.row.id, gone.deleted]).sort(),
            [
              ["a", false],
              ["b", true],
            ],
          )
          assert.deepStrictEqual(ids(yield* stores.rows("forge", { kind: "merge_request" })), ["a"])

          // The other instance closes: nothing holds the row any more.
          yield* stores.close("forge", "view", "v1")
          assert.deepStrictEqual(yield* stores.rows("forge", { kind: "merge_request" }), [])
          assert.isNull(yield* stores.instance("forge", "view", "v1"))
        }),
      ),
  )

  it.live(
    "writes the owner field of an owned row, replaces a kind given, keeps one not named",
    () =>
      withForge((stores) =>
        Effect.gen(function* () {
          const owned = { kind: "pipeline", owner: { kind: "merge_request", id: "a" } }
          yield* write(stores, {
            full: true,
            rows: {
              merge_request: [
                {
                  ...mr("a"),
                  children: {
                    pipeline: [
                      { id: 1, data: { status: "running" } },
                      { id: 2, data: { status: "passed" } },
                    ],
                  },
                },
              ],
            },
          })
          const pipelines = yield* stores.rows("forge", owned)
          assert.deepStrictEqual(pipelines.map((row) => [row.id, row.data]).sort(), [
            [1, { mergeRequest: "a", status: "running" }],
            [2, { mergeRequest: "a", status: "passed" }],
          ])
          // Owned rows are held through their owner.
          assert.deepStrictEqual(
            ids(yield* stores.known("forge", "mine", "me", "pipeline")),
            [1, 2],
          )
          assert.strictEqual((yield* stores.instance("forge", "mine", "me"))?.rows, 1)

          // The kind is not named: its rows stay, though the row itself changed.
          const kept = yield* write(stores, {
            full: true,
            rows: { merge_request: [mr("a", { state: "merged" })] },
          })
          assert.deepStrictEqual(kept.kinds.pipeline, { added: [], changed: [], gone: [] })
          assert.strictEqual(yield* stores.count("forge", owned), 2)

          // The kind is given: what is not in the list goes, what changed is said.
          const replaced = yield* write(stores, {
            full: true,
            rows: {
              merge_request: [
                {
                  ...mr("a", { state: "merged" }),
                  children: { pipeline: [{ id: 1, data: { status: "failed" } }] },
                },
              ],
            },
          })
          assert.deepStrictEqual(
            replaced.kinds.pipeline?.changed.map((change) => change.after.data.status),
            ["failed"],
          )
          assert.deepStrictEqual(
            replaced.kinds.pipeline?.gone.map((gone) => [gone.row.id, gone.deleted]),
            [[2, true]],
          )
          assert.deepStrictEqual(ids(yield* stores.rows("forge", owned)), [1])

          // An empty list removes them all.
          yield* write(stores, {
            full: true,
            rows: {
              merge_request: [{ ...mr("a", { state: "merged" }), children: { pipeline: [] } }],
            },
          })
          assert.strictEqual(yield* stores.count("forge", { kind: "pipeline" }), 0)
        }),
      ),
  )

  it.live("deletes what a row owns with it, and its values read on demand", () =>
    withForge((stores) =>
      Effect.gen(function* () {
        const { database } = yield* StoreDatabase
        yield* stores.lazyReader("forge", "pipeline", "jobs", () => Effect.succeed(["build"]))
        yield* write(stores, {
          full: true,
          rows: {
            merge_request: [
              { ...mr("a"), children: { pipeline: [{ id: 1, data: { status: "failed" } }] } },
            ],
          },
        })
        assert.deepStrictEqual(
          yield* stores.lazy("forge", "pipeline", 1, "jobs"),
          Option.some<unknown>(["build"]),
        )
        const gone = yield* write(stores, { full: true, rows: { merge_request: [] } })
        assert.deepStrictEqual(
          gone.kinds.pipeline?.gone.map((one) => [one.row.id, one.deleted]),
          [[1, true]],
        )
        for (const table of ["entities", "memberships", "lazy"]) {
          const left = database.get<{ total: number }>(`SELECT count(*) AS total FROM ${table}`)
          assert.strictEqual(left?.total, 0, table)
        }
      }),
    ),
  )

  it.live("says whether an instance holds a row, an owned one through its owner", () =>
    withForge((stores) =>
      Effect.gen(function* () {
        yield* stores.open("forge", "view", "other", {})
        yield* write(stores, {
          full: true,
          rows: {
            merge_request: [
              { ...mr("a"), children: { pipeline: [{ id: 1, data: { status: "failed" } }] } },
            ],
          },
        })
        yield* write(stores, { full: true, rows: { merge_request: [mr("b")] } }, "view", "other")
        const holds = (key: string, kind: string, id: string | number, source = "mine") =>
          stores.holds("forge", source, key, kind, id)
        assert.isTrue(yield* holds("me", "merge_request", "a"))
        assert.isTrue(yield* holds("me", "pipeline", 1))
        assert.isFalse(yield* holds("me", "merge_request", "b"))
        assert.isTrue(yield* holds("other", "merge_request", "b", "view"))
        assert.isFalse(yield* holds("other", "pipeline", 1, "view"))
        assert.isFalse(yield* holds("me", "pipeline", 2))
        assert.strictEqual(yield* diedWith(holds("me", "nope", "a")), "core.store.undeclaredKind")
      }),
    ),
  )

  it.live("writes nothing of a batch the source may not give, and says why", () =>
    withForge((stores) =>
      Effect.gen(function* () {
        yield* write(stores, { full: true, rows: { merge_request: [mr("a")] } })
        const refused = yield* Effect.flip(
          stores.apply("forge", "mine", "me", {
            full: true,
            rows: { merge_request: [mr("b")], pipeline: [{ id: 1, data: {} }] },
          }),
        )
        assert.strictEqual(keyOf(refused.message), "core.store.batch.kind")
        assert.deepStrictEqual(ids(yield* stores.rows("forge", { kind: "merge_request" })), ["a"])
        assert.strictEqual(
          keyOf(
            (yield* Effect.flip(
              stores.apply("forge", "mine", "me", {
                full: false,
                rows: { merge_request: [{ id: "zz", kept: true }] },
              }),
            )).message,
          ),
          "core.store.batch.kept",
        )
        // A source or an instance that is not there is a bug, not a batch to refuse.
        assert.strictEqual(
          yield* diedWith(stores.apply("forge", "nope", "me", { full: true, rows: {} })),
          "core.store.undeclaredSource",
        )
        assert.match(
          (yield* diedWith(stores.apply("forge", "view", "closed", { full: true, rows: {} }))) ??
            "",
          /not open/,
        )
      }),
    ),
  )

  it.live("writes nothing of a read that is no longer the instance's", () =>
    withForge((stores) =>
      Effect.gen(function* () {
        const stale = yield* stores.apply(
          "forge",
          "mine",
          "me",
          { full: true, rows: { merge_request: [mr("a")] } },
          { current: () => false },
        )
        assert.isTrue(Option.isNone(stale))
        assert.deepStrictEqual(yield* stores.rows("forge", { kind: "merge_request" }), [])
        assert.isTrue((yield* stores.instance("forge", "mine", "me"))?.first)
      }),
    ),
  )

  it.live("scrubs a secret a row, a value read on demand or an instance's parameters echo", () =>
    withForge((stores) =>
      Effect.gen(function* () {
        const redactor = yield* Redactor
        const { database } = yield* StoreDatabase
        yield* redactor.add(Redacted.make("hunter2-hunter2"))
        yield* stores.lazyReader("forge", "merge_request", "commits", () =>
          Effect.succeed([{ message: "use hunter2-hunter2" }]),
        )
        yield* stores.open("forge", "view", "v1", { token: "hunter2-hunter2" })
        yield* write(stores, {
          full: true,
          rows: {
            merge_request: [
              mr("a", {
                description: "curl -H 'Authorization: Bearer abcdef123456' and hunter2-hunter2",
                notes: [{ body: "my token is glpat-AAAABBBBCCCCDDDD" }],
              }),
            ],
          },
        })
        const row = Option.getOrThrow(yield* stores.get("forge", "merge_request", "a"))
        assert.strictEqual(
          row.data.description,
          `curl -H 'Authorization: ${REDACTED_MARK}' and ${REDACTED_MARK}`,
        )
        assert.deepStrictEqual(row.data.notes, [{ body: `my token is ${REDACTED_MARK}` }])
        assert.deepStrictEqual(
          yield* stores.lazy("forge", "merge_request", "a", "commits"),
          Option.some<unknown>([{ message: `use ${REDACTED_MARK}` }]),
        )
        // Nothing of it is in the file, whatever the table.
        const kept = JSON.stringify([
          database.all("SELECT * FROM entities"),
          database.all("SELECT * FROM lazy"),
          database.all("SELECT * FROM sources"),
        ])
        for (const secret of ["hunter2-hunter2", "abcdef123456", "glpat-AAAABBBBCCCCDDDD"]) {
          assert.notInclude(kept, secret)
        }
      }),
    ),
  )
})

describe("Stores, instances", () => {
  it.live("finds an instance as it was with the same parameters, starts it over with others", () =>
    withForge((stores) =>
      Effect.gen(function* () {
        yield* stores.open("forge", "view", "v1", { labels: ["ready"], state: "opened" })
        yield* write(stores, { full: true, rows: { merge_request: [mr("a")] } }, "view", "v1")
        yield* write(stores, { full: true, rows: { merge_request: [mr("a"), mr("b")] } })

        // The same parameters, written another way.
        const same = yield* stores.open("forge", "view", "v1", {
          state: "opened",
          labels: ["ready"],
        })
        assert.deepStrictEqual([same.first, same.rows], [false, 1])

        const other = yield* stores.open("forge", "view", "v1", { state: "merged" })
        assert.deepStrictEqual([other.first, other.rows, other.readAt], [true, 0, null])
        assert.deepStrictEqual(yield* stores.known("forge", "view", "v1", "merge_request"), [])
        // What another instance holds stays.
        assert.deepStrictEqual(ids(yield* stores.rows("forge", { kind: "merge_request" })), [
          "a",
          "b",
        ])
        const next = yield* write(
          stores,
          { full: true, rows: { merge_request: [mr("b")] } },
          "view",
          "v1",
        )
        assert.isTrue(next.first)
        assert.deepStrictEqual(yield* stores.instances("forge", "view"), ["v1"])
        assert.strictEqual(
          yield* diedWith(stores.open("forge", "nope", "k", null)),
          "core.store.undeclaredSource",
        )
      }),
    ),
  )

  it.live("keeps why an instance fails until a read of it is written", () =>
    withForge((stores) =>
      Effect.gen(function* () {
        yield* stores.failed("forge", "mine", "me", 1_000, literal("No answer"))
        const failing = yield* stores.instance("forge", "mine", "me")
        assert.deepStrictEqual(
          [failing?.failingSince, failing?.message, failing?.first],
          [1_000, literal("No answer"), true],
        )
        yield* write(stores, { full: true, rows: {} })
        const read = yield* stores.instance("forge", "mine", "me")
        assert.deepStrictEqual(
          [read?.failingSince, read?.message, read?.first],
          [null, null, false],
        )
      }),
    ),
  )

  it.live("empties a store: its rows go, and the next read of each instance is its first", () =>
    withForge((stores) =>
      Effect.gen(function* () {
        yield* stores.declare("notes", NOTES)
        yield* stores.open("notes", "all", "all", null)
        yield* stores.apply("notes", "all", "all", {
          full: true,
          rows: { note: [{ id: "n", data: { state: "open" } }] },
        })
        yield* write(stores, { full: true, rows: { merge_request: [mr("a")] } })

        yield* stores.empty("forge")
        assert.deepStrictEqual(yield* stores.rows("forge", { kind: "merge_request" }), [])
        const state = yield* stores.instance("forge", "mine", "me")
        assert.deepStrictEqual([state?.first, state?.rows, state?.readAt], [true, 0, null])
        const again = yield* write(stores, { full: true, rows: { merge_request: [mr("a")] } })
        assert.isTrue(again.first)
        assert.deepStrictEqual(ids(again.kinds.merge_request?.added ?? []), ["a"])
        // Its neighbour kept everything.
        assert.strictEqual(yield* stores.count("notes", { kind: "note" }), 1)
        assert.isFalse((yield* stores.instance("notes", "all", "all"))?.first)
      }),
    ),
  )
})

describe("Stores, emptying the file", () => {
  it.live("leaves no write-ahead log behind once the file gave back its room", () =>
    Effect.gen(function* () {
      const directory = yield* temporary
      yield* runAt(
        directory,
        Effect.gen(function* () {
          const stores = yield* Stores
          yield* stores.declare("forge", FORGE)
          yield* stores.open("forge", "mine", "me", null)
          yield* write(stores, {
            full: true,
            rows: { merge_request: Array.from({ length: 50 }, (_, index) => mr(`m${index}`)) },
          })
          yield* stores.empty("forge")
          // VACUUM writes through the log: emptied after it, the log holds nothing.
          const log = join(directory, STORE_FOLDER, `${STORE_FILE}-wal`)
          assert.strictEqual(existsSync(log) ? statSync(log).size : 0, 0)
        }),
      )
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )
})

describe("Stores, reading", () => {
  it.live("narrows the rows by a field, a label, a reference, an instance or an owner", () =>
    withForge((stores) =>
      Effect.gen(function* () {
        const { database } = yield* StoreDatabase
        yield* stores.open("forge", "view", "v1", null)
        yield* write(stores, {
          full: true,
          rows: {
            merge_request: [
              mr("a", { labels: ["ready", "backend"], project: 7 }),
              mr("b", { state: "merged", draft: true, project: 8 }),
              mr("c", { labels: ["ready"], project: 8 }),
            ],
          },
        })
        yield* write(stores, { full: true, rows: { merge_request: [mr("z")] } }, "view", "v1")
        const where = (narrowed: Record<string, string | number | boolean>) =>
          Effect.map(stores.rows("forge", { kind: "merge_request", where: narrowed }), ids)

        assert.deepStrictEqual(yield* where({ state: "opened" }), ["a", "c", "z"])
        assert.deepStrictEqual(yield* where({ draft: true }), ["b"])
        assert.deepStrictEqual(yield* where({ labels: "ready" }), ["a", "c"])
        assert.deepStrictEqual(yield* where({ project: 8 }), ["b", "c"])
        assert.deepStrictEqual(yield* where({ project: "8", labels: "ready" }), ["c"])
        assert.strictEqual(
          yield* stores.count("forge", {
            kind: "merge_request",
            source: { name: "mine", key: "me" },
            where: { state: "opened" },
          }),
          2,
        )
        assert.deepStrictEqual(
          Option.getOrThrow(yield* stores.get("forge", "merge_request", "b")).data.state,
          "merged",
        )
        assert.strictEqual(
          yield* diedWith(stores.rows("forge", { kind: "merge_request", where: { title: "A" } })),
          "core.store.undeclaredField",
        )
        assert.strictEqual(
          yield* diedWith(stores.get("forge", "note", "n")),
          "core.store.undeclaredKind",
        )

        // An indexed field is served by its index.
        const plan = database
          .all<{ detail: string }>(
            "EXPLAIN QUERY PLAN SELECT id, data, fetched_at FROM entities WHERE store = 'forge' AND kind = 'merge_request' AND json_extract(data, '$.state') = ?",
            ["opened"],
          )
          .map((row) => row.detail)
          .join("\n")
        assert.include(plan, "ix/forge/merge_request/state")
      }),
    ),
  )

  it.live("reads a value on demand once, keeps it, and reads it again when its row changed", () =>
    withForge((stores) =>
      Effect.gen(function* () {
        const reads = yield* Ref.make(0)
        yield* stores.lazyReader("forge", "merge_request", "commits", (row) =>
          Effect.map(
            Ref.updateAndGet(reads, (n) => n + 1),
            (n) => ({ of: row.id, read: n }),
          ),
        )
        yield* write(stores, { full: true, rows: { merge_request: [mr("a")] } })
        const commits = stores.lazy("forge", "merge_request", "a", "commits")
        assert.deepStrictEqual(yield* commits, Option.some<unknown>({ of: "a", read: 1 }))
        assert.deepStrictEqual(yield* commits, Option.some<unknown>({ of: "a", read: 1 }))

        // Read again as it was, or kept: the value stays.
        yield* write(stores, { full: true, rows: { merge_request: [mr("a")] } })
        yield* write(stores, { full: true, rows: { merge_request: [{ id: "a", kept: true }] } })
        assert.deepStrictEqual(yield* commits, Option.some<unknown>({ of: "a", read: 1 }))

        yield* write(stores, {
          full: true,
          rows: { merge_request: [mr("a", { state: "merged" })] },
        })
        assert.deepStrictEqual(yield* commits, Option.some<unknown>({ of: "a", read: 2 }))

        // No row, no value, and no read.
        assert.isTrue(Option.isNone(yield* stores.lazy("forge", "merge_request", "zz", "commits")))
        assert.strictEqual(yield* Ref.get(reads), 2)
        assert.strictEqual(
          yield* diedWith(stores.lazy("forge", "merge_request", "a", "diff")),
          "core.store.undeclaredLazy",
        )
        // Declared, and given no reader.
        assert.strictEqual(
          yield* diedWith(stores.lazy("forge", "pipeline", 1, "jobs")),
          "core.store.undeclaredLazy",
        )
      }),
    ),
  )

  it.live("gives the rows of a watch at once, then after a write that changed its kind", () =>
    withForge((stores) =>
      Effect.gen(function* () {
        yield* write(stores, { full: true, rows: { merge_request: [mr("a")] } })
        const seen = yield* Ref.make<ReadonlyArray<ReadonlyArray<Row["id"]>>>([])
        const watching = yield* Effect.forkChild(
          stores
            .watch("forge", { kind: "merge_request", where: { state: "opened" } })
            .pipe(Stream.runForEach((rows) => Ref.update(seen, (all) => [...all, ids(rows)]))),
        )
        const settled = Effect.sleep(WATCH_SETTLE_MS + 200)
        yield* settled
        assert.deepStrictEqual(yield* Ref.get(seen), [["a"]])

        // Read again as it was, or another kind changed: nothing to give.
        yield* write(stores, {
          full: true,
          rows: { merge_request: [mr("a")], project: [{ id: 7, data: { path: "group/app" } }] },
        })
        yield* settled
        assert.deepStrictEqual(yield* Ref.get(seen), [["a"]])

        // Two writes in a row settle into one.
        yield* write(stores, { full: false, rows: { merge_request: [mr("b")] } })
        yield* write(stores, { full: false, rows: { merge_request: [mr("c")] } })
        yield* settled
        assert.deepStrictEqual(yield* Ref.get(seen), [["a"], ["a", "b", "c"]])

        yield* stores.empty("forge")
        yield* settled
        assert.deepStrictEqual((yield* Ref.get(seen)).at(-1), [])
        yield* Fiber.interrupt(watching)
      }),
    ),
  )
})
