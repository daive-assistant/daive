import {
  type CatalogSnapshot,
  isTextKey,
  literal,
  type NamedSchema,
  type RecordType,
  type Refused,
  referenceTo,
} from "@daive/sdk/contracts"
import { Catalog, PluginContext } from "@daive/sdk/server"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import { Effect, Exit, FileSystem, Layer, Option, Path, Stream, SubscriptionRef } from "effect"
import { AgentStore, textOf } from "../src/server/application/AgentStore.ts"
import type { AgentDocument } from "../src/shared/index.ts"
import { pluginContextAt } from "./fixtures.ts"

const agent: AgentDocument = {
  version: 1,
  name: "review",
  label: "Review",
  description: "Reviews the branch.",
  instructions: "Review this branch.",
  inputs: [],
  bindings: [],
}

/** The store, on a temporary folder standing for the project: its agents in `<project>/agents`. */
const withStore = <A, E>(
  body: (folder: string) => Effect.Effect<A, E, AgentStore>,
  snapshots: Stream.Stream<CatalogSnapshot> = Stream.never,
) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const root = yield* fs.makeTempDirectoryScoped({ prefix: "daive-agents-" })
    const context = pluginContextAt(root)
    yield* fs.makeDirectory(context.dataDirectory, { recursive: true })
    yield* fs.makeDirectory(path.dirname(context.authoredDirectory), { recursive: true })
    return yield* body(context.authoredDirectory).pipe(
      Effect.provide(
        AgentStore.layer.pipe(
          Layer.provide(
            Layer.merge(
              Layer.succeed(PluginContext, context),
              Layer.succeed(
                Catalog,
                Catalog.of({ changes: snapshots } as unknown as Catalog["Service"]),
              ),
            ),
          ),
        ),
      ),
    )
  }).pipe(Effect.provide(NodeServices.layer))

const refusal = (exit: Exit.Exit<unknown, Refused>) =>
  Exit.isFailure(exit)
    ? Option.match(Exit.findErrorOption(exit), {
        onNone: () => null,
        onSome: (error) => ({
          key: isTextKey(error.message) ? error.message.key : null,
          at: (error.issues ?? []).map((issue) => `${issue.at}:${issue.code}`),
        }),
      })
    : null

/** Waits until the store lists an agent named `name`, writing its file again until it is seen. */
const seenAfter = (write: Effect.Effect<void, unknown>, name: string) =>
  Effect.gen(function* () {
    const store = yield* AgentStore
    return yield* write.pipe(
      Effect.andThen(
        store.entries.pipe(
          Stream.filter((all) => all.some((one) => one.name === name)),
          Stream.runHead,
          Effect.timeout("1500 millis"),
        ),
      ),
      Effect.retry({ times: 10 }),
    )
  })

describe("the agents store", () => {
  it.live("makes no folder in the project until an agent is saved", () =>
    withStore((folder) =>
      Effect.gen(function* () {
        const store = yield* AgentStore
        const fs = yield* FileSystem.FileSystem
        assert.strictEqual(store.folder, folder)
        assert.deepStrictEqual(yield* store.current, [])
        assert.isFalse(yield* fs.exists(folder))
      }).pipe(Effect.provide(NodeServices.layer)),
    ),
  )

  it.live("saves an agent as its own file in the project, and lists it", () =>
    withStore((folder) =>
      Effect.gen(function* () {
        const store = yield* AgentStore
        const fs = yield* FileSystem.FileSystem
        const saved = yield* store.save(agent, null, null)
        assert.strictEqual(saved.name, "review")
        assert.strictEqual(saved.file, `${folder}/review.json`)
        assert.strictEqual(yield* fs.readFileString(`${folder}/review.json`), textOf(agent))
        assert.deepStrictEqual(
          (yield* store.current).map((one) => one.name),
          ["review"],
        )
        // Nothing else: no hidden file left behind by the atomic write.
        assert.deepStrictEqual(yield* fs.readDirectory(folder), ["review.json"])
      }).pipe(Effect.provide(NodeServices.layer)),
    ),
  )

  it.live("lists a file of another version with why, and leaves it as it is", () =>
    withStore((folder) =>
      Effect.gen(function* () {
        const store = yield* AgentStore
        const fs = yield* FileSystem.FileSystem
        yield* fs.makeDirectory(folder, { recursive: true })
        const old = `${JSON.stringify({ ...agent, version: 2, name: "old" })}\n`
        yield* fs.writeFileString(`${folder}/old.json`, old)
        // A save reads the folder again.
        yield* store.save(agent, null, null)
        const entry = yield* store.get("old")
        assert.isNull(entry?.document)
        assert.deepStrictEqual(
          entry?.issues.map((issue) => issue.code),
          ["agents.issue.unreadable"],
        )
        assert.strictEqual(yield* fs.readFileString(`${folder}/old.json`), old)
      }).pipe(Effect.provide(NodeServices.layer)),
    ),
  )

  it.live("leaves out what is not an agent file: another extension, a hidden file", () =>
    withStore((folder) =>
      Effect.gen(function* () {
        const store = yield* AgentStore
        const fs = yield* FileSystem.FileSystem
        yield* fs.makeDirectory(folder, { recursive: true })
        yield* fs.writeFileString(`${folder}/README.md`, "# Our agents\n")
        yield* fs.writeFileString(`${folder}/.draft.json`, "{}")
        yield* store.save(agent, null, null)
        assert.deepStrictEqual(
          (yield* store.current).map((one) => one.name),
          ["review"],
        )
      }).pipe(Effect.provide(NodeServices.layer)),
    ),
  )

  it.live("refuses an agent with problems, each at its field", () =>
    withStore(() =>
      Effect.gen(function* () {
        const store = yield* AgentStore
        const exit = yield* Effect.exit(
          store.save({ ...agent, name: "Bad Name", label: "" }, null, null),
        )
        assert.deepStrictEqual(refusal(exit), {
          key: "agents.refused.invalid",
          at: ["name:agents.issue.nameInvalid", "label:agents.issue.labelEmpty"],
        })
      }),
    ),
  )

  it.live("refuses a name another agent has, and a file changed since it was read", () =>
    withStore(() =>
      Effect.gen(function* () {
        const store = yield* AgentStore
        const first = yield* store.save(agent, null, null)
        const taken = yield* Effect.exit(store.save(agent, null, null))
        assert.deepStrictEqual(refusal(taken), {
          key: "agents.refused.invalid",
          at: ["name:agents.issue.nameTaken"],
        })
        yield* store.save({ ...agent, label: "Review 2" }, "review", first.digest)
        const stale = yield* Effect.exit(
          store.save({ ...agent, label: "Review 3" }, "review", first.digest),
        )
        assert.deepStrictEqual(refusal(stale), { key: "agents.refused.changed", at: [] })
        const unknown = yield* Effect.exit(store.save(agent, "gone", null))
        assert.deepStrictEqual(refusal(unknown), { key: "agents.refused.unknown", at: [] })
      }),
    ),
  )

  it.live("renames an agent: its old file goes", () =>
    withStore((folder) =>
      Effect.gen(function* () {
        const store = yield* AgentStore
        const fs = yield* FileSystem.FileSystem
        const first = yield* store.save(agent, null, null)
        yield* store.save({ ...agent, name: "review-mr" }, "review", first.digest)
        assert.isFalse(yield* fs.exists(`${folder}/review.json`))
        assert.deepStrictEqual(
          (yield* store.current).map((one) => one.name),
          ["review-mr"],
        )
        yield* store.remove("review-mr")
        assert.deepStrictEqual(yield* store.current, [])
      }).pipe(Effect.provide(NodeServices.layer)),
    ),
  )

  it.live("deletes only a file of its folder: a name with `..` is refused", () =>
    withStore((folder) =>
      Effect.gen(function* () {
        const store = yield* AgentStore
        const fs = yield* FileSystem.FileSystem
        yield* fs.makeDirectory(folder, { recursive: true })
        // `<project>/package.json`, next to the agents folder, standing for the project's own files.
        yield* fs.writeFileString(`${folder}/../package.json`, "{}")
        for (const name of ["../package", "x/../../package", `${folder}/../package`]) {
          const exit = yield* Effect.exit(store.remove(name))
          assert.deepStrictEqual(refusal(exit), { key: "agents.refused.unknown", at: [] })
        }
        assert.isTrue(yield* fs.exists(`${folder}/../package.json`))
        // A file written by hand under a name the pattern refuses stays deletable.
        yield* fs.writeFileString(`${folder}/Old Name.json`, "{}")
        yield* store.save(agent, null, null)
        yield* store.remove("Old Name")
        assert.isFalse(yield* fs.exists(`${folder}/Old Name.json`))
      }).pipe(Effect.provide(NodeServices.layer)),
    ),
  )

  it.live("follows a schema that changes, its file as it was", () =>
    Effect.gen(function* () {
      const finding = (record: Record<string, "path" | "text">): NamedSchema => ({
        name: "schemas.finding",
        plugin: "core",
        label: literal("Finding"),
        description: "",
        type: { record, required: Object.keys(record) },
        mine: true,
      })
      const snapshotOf = (schema: NamedSchema) =>
        ({
          schemas: [schema],
          functions: [],
          operations: [],
          targetKinds: [],
          stores: [],
        }) as unknown as CatalogSnapshot
      const before = finding({ file: "path" })
      const after = finding({ file: "path", why: "text" })
      const catalog = yield* SubscriptionRef.make(snapshotOf(before))
      yield* withStore(
        () =>
          Effect.gen(function* () {
            const store = yield* AgentStore
            const type = referenceTo(before)
            const typeWhen = (held: boolean) =>
              store.entries.pipe(
                Stream.map((all) => all[0]?.document?.inputs[0]?.type),
                Stream.filter(
                  (one) => one !== undefined && typeof one === "object" && "seen" in one === held,
                ),
                Stream.runHead,
                Effect.timeout("2 seconds"),
              )
            const saved = yield* store.save(
              { ...agent, inputs: [{ name: "finding", type, label: literal("Finding") }] },
              null,
              null,
            )
            yield* SubscriptionRef.set(catalog, snapshotOf(after))
            assert.deepStrictEqual(Option.getOrNull(yield* typeWhen(true)), {
              ...(after.type as RecordType),
              named: "schemas.finding",
              seen: before.type,
            })
            assert.strictEqual((yield* store.get("review"))?.digest, saved.digest)
            yield* SubscriptionRef.set(catalog, snapshotOf(before))
            assert.deepStrictEqual(Option.getOrNull(yield* typeWhen(false)), type)
          }),
        SubscriptionRef.changes(catalog),
      )
    }).pipe(Effect.scoped),
  )

  it.live(
    "sees a file edited by hand, in a folder that was made after it started",
    () =>
      withStore((folder) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem
          // The folder comes later (a `git pull`, made by hand): looked for, then watched.
          const first = yield* seenAfter(
            fs
              .makeDirectory(folder, { recursive: true })
              .pipe(
                Effect.andThen(
                  fs.writeFileString(
                    `${folder}/by-hand.json`,
                    textOf({ ...agent, name: "by-hand", label: "By hand" }),
                  ),
                ),
              ),
            "by-hand",
          )
          assert.isTrue(Option.isSome(first))
          const second = yield* seenAfter(
            fs.writeFileString(
              `${folder}/again.json`,
              textOf({ ...agent, name: "again", label: "Again" }),
            ),
            "again",
          )
          assert.isTrue(Option.isSome(second))
        }).pipe(Effect.provide(NodeServices.layer)),
      ),
    20_000,
  )
})
