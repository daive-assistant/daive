import {
  type Grant,
  literal,
  ME_GRANT,
  ROOT,
  Session,
  UNTRUSTED_NOTICE,
} from "@daive/sdk/contracts"
import type { OperationSpec, SessionCall } from "@daive/sdk/server"
import { assert, describe, it } from "@effect/vitest"
import { Cause, Effect, Exit, Fiber, Schema, Stream } from "effect"
import { TestClock } from "effect/testing"
import {
  Catalog,
  OPERATION_TIMEOUT,
  Operations,
  type PreparedCall,
  parametersOf,
  runCall,
} from "../../../src/server/catalog/index.ts"
import { ToolRegistry } from "../../../src/server/sessions/index.ts"
import { keyOf } from "../../helpers.ts"
import { type Item, itemKind, withCatalog } from "./catalogKit.ts"

const MR = "forge.merge_request"

const readMr = (overrides: Partial<OperationSpec<Item>> = {}): OperationSpec<Item> => ({
  id: "read_merge_request",
  kind: "merge_request",
  label: literal("Read a merge request"),
  description: "Reads a merge request.",
  inputs: [
    { name: "depth", type: "number", label: literal("Depth") },
    { name: "note", type: "string", label: literal("Note"), required: false },
  ],
  outputs: [{ name: "title", type: "string", label: literal("Title"), description: "Its title." }],
  effect: "read",
  trust: "team",
  run: (item, input) => Effect.succeed({ title: `MR ${item.id} at depth ${input.depth}` }),
  ...overrides,
})

/** A session as a tool call sees it; `run` when a run opened it, holding `grant`. */
const sessionOf = (run: string | null, grant: Grant = ME_GRANT) =>
  Schema.decodeUnknownSync(Session)({
    id: "s1",
    title: "s1",
    cwd: "/tmp",
    status: "running",
    model: null,
    effort: null,
    permissionMode: "default",
    origin: null,
    run,
    workspace: null,
    worktree: null,
    result: null,
    readOutside: false,
    grant,
    createdAt: 0,
    updatedAt: 0,
    started: true,
    live: true,
    pending: [],
    queued: [],
    costUsd: 0,
  })

const callOf = (run: string | null = null, grant: Grant = ME_GRANT): SessionCall => ({
  caller: "Session",
  session: sessionOf(run, grant),
})

const defectOf = <A, E>(exit: Exit.Exit<A, E>) =>
  Exit.isFailure(exit) && Cause.hasDies(exit.cause) ? Cause.pretty(exit.cause) : null

/** The tool given under `name` to a session that names it. */
const toolNamed = (name: string) =>
  Effect.gen(function* () {
    const tools = yield* (yield* ToolRegistry).toolsFor([name])
    const found = tools.find((tool) => tool.name === name)
    assert.isDefined(found)
    if (found === undefined) throw new Error(name)
    return found.tool
  })

/** The forge's kind, registered. */
const withForge = Effect.gen(function* () {
  const catalog = yield* Catalog
  yield* catalog.registerTargetKind("forge", itemKind("forge", "merge_request"))
  return catalog
})

describe("the operations", () => {
  it.live(
    "derives one session tool per operation, listed in the catalog, gone with its plugin",
    () =>
      withCatalog(() =>
        Effect.gen(function* () {
          const catalog = yield* withForge
          const registry = yield* ToolRegistry
          yield* Effect.scoped(
            Effect.gen(function* () {
              yield* catalog.registerOperation("forge", readMr())
              const tool = yield* toolNamed("forge_read_merge_request")
              assert.strictEqual(tool.everywhere, true)
              assert.strictEqual(tool.writes, false)
              assert.strictEqual(tool.trust, "team")
              assert.isUndefined(tool.confirm)
              assert.deepStrictEqual(yield* registry.names, ["forge_read_merge_request"])
              const snapshot = yield* Stream.runHead(catalog.snapshot)
              assert.deepStrictEqual(
                snapshot._tag === "Some" ? snapshot.value.operations.map((op) => op.id) : [],
                ["forge.read_merge_request"],
              )
              // An operation's tool is not listed again among the plugins' own tools.
              assert.deepStrictEqual(snapshot._tag === "Some" ? snapshot.value.tools : null, [])
            }),
          )
          assert.deepStrictEqual(yield* registry.toolsFor([]), [])
          assert.deepStrictEqual(yield* registry.names, [])
        }).pipe(Effect.scoped),
      ),
  )

  it.live("gives a read to every session, and a write only to one that names it", () =>
    withCatalog(() =>
      Effect.gen(function* () {
        const catalog = yield* withForge
        const registry = yield* ToolRegistry
        yield* catalog.registerOperation("forge", readMr())
        yield* catalog.registerOperation(
          "forge",
          readMr({ id: "add_label", effect: "write", trust: "own", outputs: [] }),
        )
        const names = (tools: ReadonlyArray<{ readonly name: string }>) =>
          tools.map((tool) => tool.name).toSorted()
        // Named by nobody: the read only.
        assert.deepStrictEqual(names(yield* registry.toolsFor([])), ["forge_read_merge_request"])
        assert.deepStrictEqual(names(yield* registry.toolsFor(["other_tool"])), [
          "forge_read_merge_request",
        ])
        // Named by the session's spec (an action's `tools`): the write too.
        assert.deepStrictEqual(names(yield* registry.toolsFor(["forge_add_label"])), [
          "forge_add_label",
          "forge_read_merge_request",
        ])
        // A session given only some Daive tools gets those and no other, a read included.
        assert.deepStrictEqual(names(yield* registry.toolsFor([], ["forge_add_label"])), [
          "forge_add_label",
        ])
        assert.deepStrictEqual(names(yield* registry.toolsFor(["forge_add_label"], ["x_y"])), [])
        const write = (yield* registry.registered).find((one) => one.name === "forge_add_label")
        assert.strictEqual(write?.tool.everywhere, false)
      }).pipe(Effect.scoped),
    ),
  )

  it.live("refuses an operation whose effect is neither a read nor a write", () =>
    withCatalog(() =>
      Effect.gen(function* () {
        const catalog = yield* withForge
        const exit = yield* Effect.exit(
          catalog.registerOperation(
            "forge",
            readMr({ id: "drop", effect: "delete" as unknown as "write" }),
          ),
        )
        assert.include(defectOf(exit) ?? "", 'its effect is "read" or "write"')
        assert.deepStrictEqual(yield* (yield* ToolRegistry).names, [])
      }).pipe(Effect.scoped),
    ),
  )

  it.effect("tells the model that a write cut by the time limit may have been done", () =>
    Effect.gen(function* () {
      const callOn = (effect: "read" | "write"): PreparedCall => ({
        operation: readMr({ effect, run: () => Effect.never }),
        entity: null,
        target: null,
        input: {},
        outside: false,
      })
      const cut = (effect: "read" | "write") =>
        Effect.gen(function* () {
          const fiber = yield* Effect.forkChild(Effect.flip(runCall(callOn(effect))))
          yield* TestClock.adjust(OPERATION_TIMEOUT)
          return yield* Fiber.join(fiber)
        })
      const write = yield* cut("write")
      assert.strictEqual(keyOf(write.message), "core.targets.operationTimedOut")
      assert.match(write.reason, /may have been done, in part/)
      assert.match(write.reason, /Check its target before calling it again/)
      const read = yield* cut("read")
      assert.notMatch(read.reason, /may have been done/)
    }),
  )

  it.live("resolves its target, checks inputs and outputs, and fences a team result", () =>
    withCatalog(() =>
      Effect.gen(function* () {
        const catalog = yield* withForge
        yield* catalog.registerOperation("forge", readMr())
        const tool = yield* toolNamed("forge_read_merge_request")

        const result = yield* tool.handler({ target: `${MR}:42`, depth: 2 }, callOf())
        assert.strictEqual(
          result,
          `${UNTRUSTED_NOTICE}\n\`\`\`\n${JSON.stringify({ title: "MR 42 at depth 2" }, null, 2)}\n\`\`\``,
        )

        const noTarget = yield* Effect.flip(tool.handler({ depth: 2 }, callOf()))
        assert.match(noTarget.message, /Name the target/)
        const badTarget = yield* Effect.flip(tool.handler({ target: "nope", depth: 2 }, callOf()))
        assert.match(badTarget.message, /exactly one target/)
        const missing = yield* Effect.flip(tool.handler({ target: `${MR}:42` }, callOf()))
        assert.match(missing.message, /"depth" is required/)

        // The target of the run that opened the session, when it names none.
        yield* (yield* Operations).useRuns({
          factsOf: () => Effect.succeed({ targets: { mr: [{ kind: MR, id: "7", label: "!7" }] } }),
          produced: () => Effect.void,
        })
        const fromRun = yield* tool.handler({ depth: 1 }, callOf("run-1"))
        assert.include(String(fromRun), "MR 7 at depth 1")
      }).pipe(Effect.scoped),
    ),
  )

  it.live("reads the targets its input names, inside an object and a list too", () =>
    withCatalog(() =>
      Effect.gen(function* () {
        const given: Array<unknown> = []
        yield* (yield* withForge).registerOperation(
          "forge",
          readMr({
            inputs: [
              {
                name: "pairs",
                label: literal("Pairs"),
                type: { record: { about: { list: { target: MR } } } },
              },
            ],
            run: (item, input) =>
              Effect.sync(() => {
                given.push(input.pairs)
                return { title: item.id }
              }),
          }),
        )
        const tool = yield* toolNamed("forge_read_merge_request")
        const target = `${MR}:42`
        yield* tool.handler({ target, pairs: { about: [`${MR}:7`] } }, callOf())
        assert.containSubset(given, [{ about: [{ kind: MR, id: "7" }] }])
        const wrong = yield* Effect.flip(
          tool.handler({ target, pairs: { about: ["nope"] } }, callOf()),
        )
        assert.include(wrong.message, "pairs.about.0")
        assert.lengthOf(given, 1)
      }).pipe(Effect.scoped),
    ),
  )

  it.live("marks the session and fences as outside what it returns of an outside target", () =>
    withCatalog(() =>
      Effect.gen(function* () {
        const catalog = yield* Catalog
        yield* catalog.registerTargetKind(
          "forge",
          itemKind("forge", "merge_request", { outside: (item) => item.id === "13" }),
        )
        yield* catalog.registerOperation("forge", readMr())
        const tool = yield* toolNamed("forge_read_merge_request")
        let marked = 0
        const call: SessionCall = {
          ...callOf(),
          markOutside: Effect.sync(() => {
            marked += 1
          }),
        }
        yield* tool.handler({ target: `${MR}:42`, depth: 1 }, call)
        assert.strictEqual(marked, 0)
        const result = yield* tool.handler({ target: `${MR}:13`, depth: 1 }, call)
        assert.strictEqual(marked, 1)
        assert.include(String(result), UNTRUSTED_NOTICE)
      }).pipe(Effect.scoped),
    ),
  )

  it.live("dies on an output the operation did not declare", () =>
    withCatalog(() =>
      Effect.gen(function* () {
        const catalog = yield* withForge
        yield* catalog.registerOperation(
          "forge",
          readMr({ trust: "own", run: () => Effect.succeed({ title: 3 }) }),
        )
        const tool = yield* toolNamed("forge_read_merge_request")
        const exit = yield* Effect.exit(tool.handler({ target: `${MR}:1`, depth: 1 }, callOf()))
        assert.match(defectOf(exit) ?? "", /wrong output/)
      }).pipe(Effect.scoped),
    ),
  )

  it.live("a write with a confirmation of its own asks on its preview", () =>
    withCatalog(() =>
      Effect.gen(function* () {
        const catalog = yield* withForge
        yield* catalog.registerOperation(
          "forge",
          readMr({
            id: "post_comment",
            effect: "write",
            trust: "own",
            inputs: [{ name: "body", type: "markdown", label: literal("Body") }],
            outputs: [],
            run: () => Effect.succeed({}),
            confirm: {
              preview: (item, input) =>
                Effect.succeed({
                  operation: "forge.post_comment",
                  label: literal("Post a comment"),
                  target: { kind: MR, id: item.id, label: `!${item.id}` },
                  text: typeof input.body === "string" ? input.body : null,
                  facts: [],
                }),
              allow: literal("Post"),
            },
          }),
        )
        const tool = yield* toolNamed("forge_post_comment")
        assert.isTrue(tool.writes)
        const confirm = tool.confirm
        if (confirm === undefined) return assert.fail("a write asks")
        const preview = yield* confirm.preview({ target: `${MR}:7`, body: "Hi" }, callOf())
        assert.deepStrictEqual(preview.target, { kind: MR, id: "7", label: "!7" })
        assert.strictEqual(preview.text, "Hi")
        assert.deepStrictEqual(confirm.allow, literal("Post"))
        // A preview that cannot resolve its target says why, as the operation would.
        const unprepared = yield* Effect.flip(confirm.preview({ body: "Hi" }, callOf()))
        assert.match(unprepared.reason, /Name the target/)
        assert.strictEqual(keyOf(unprepared.message), "core.targets.operationUnprepared")
        assert.deepStrictEqual(yield* tool.handler({ target: `${MR}:7`, body: "Hi" }, callOf()), {})
      }).pipe(Effect.scoped),
    ),
  )

  it.live(
    "a write without a confirmation of its own asks all the same, on the core's preview",
    () =>
      withCatalog(() =>
        Effect.gen(function* () {
          const catalog = yield* withForge
          yield* catalog.registerOperation(
            "forge",
            readMr({
              id: "add_label",
              effect: "write",
              trust: "own",
              inputs: [
                { name: "label", type: "string", label: literal("Label") },
                { name: "note", type: "string", label: literal("Note"), required: false },
              ],
              outputs: [],
              run: () => Effect.succeed({}),
            }),
          )
          const snapshot = yield* Stream.runHead(catalog.snapshot)
          assert.strictEqual(
            snapshot._tag === "Some" ? snapshot.value.operations[0]?.confirm : null,
            true,
          )
          const tool = yield* toolNamed("forge_add_label")
          const confirm = tool.confirm
          if (confirm === undefined) return assert.fail("a write always asks")
          assert.isUndefined(confirm.when)
          const preview = yield* confirm.preview({ target: `${MR}:7`, label: "bug" }, callOf())
          assert.deepStrictEqual(preview, {
            operation: "forge.add_label",
            label: literal("Read a merge request"),
            target: { kind: MR, id: "7", label: `${MR}:7` },
            text: null,
            facts: [{ label: literal("Label"), value: "bug" }],
          })
        }).pipe(Effect.scoped),
      ),
  )

  it.live("refuses a write in a session nobody is behind, before any preview, run or not", () =>
    withCatalog(() =>
      Effect.gen(function* () {
        const catalog = yield* withForge
        yield* catalog.registerOperation(
          "forge",
          readMr({ id: "add_label", effect: "write", trust: "own", outputs: [] }),
        )
        // The runs know none of them: purged, or never. The session's own grant answers.
        yield* (yield* Operations).useRuns({
          factsOf: () => Effect.succeed(null),
          produced: () => Effect.void,
        })
        const tool = yield* toolNamed("forge_add_label")
        const refuse = tool.refuse
        if (refuse === undefined) return assert.fail("a write may be refused")
        const nobody: Grant = { ...ROOT, behind: "nobody", maxMode: "auto", gesture: false }
        assert.match((yield* refuse(callOf("purged", nobody))) ?? "", /never leaves/)
        assert.match((yield* refuse(callOf(null, nobody))) ?? "", /never leaves/)
        assert.isNull(yield* refuse(callOf("purged", { ...nobody, behind: "rule" })))
        assert.isNull(yield* refuse(callOf()))
      }).pipe(Effect.scoped),
    ),
  )

  it.live("runs an operation on no target, and links what a write made to the session's run", () =>
    withCatalog(() =>
      Effect.gen(function* () {
        const catalog = yield* withForge
        const produced: Array<[string, ReadonlyArray<string>]> = []
        yield* (yield* Operations).useRuns({
          factsOf: () => Effect.succeed({ targets: {} }),
          produced: (run, made) =>
            Effect.sync(() => void produced.push([run, made.map((it) => it.id)])),
        })
        const create: OperationSpec<null> = {
          id: "create_merge_request",
          kind: "merge_request",
          targetless: true,
          label: literal("Create a merge request"),
          description: "Creates a merge request.",
          inputs: [{ name: "title", type: "string", label: literal("Title") }],
          outputs: [
            { name: "made", type: { target: MR }, label: literal("Made"), description: "It." },
          ],
          effect: "write",
          trust: "own",
          run: (none, input) =>
            Effect.succeed({
              made: { kind: MR, id: none === null ? "9" : "?", label: String(input.title) },
            }),
        }
        yield* catalog.registerOperation("forge", create)
        const snapshot = yield* Stream.runHead(catalog.snapshot)
        assert.deepStrictEqual(
          snapshot._tag === "Some" ? snapshot.value.operations.map((op) => op.targetless) : [],
          [true],
        )
        const tool = yield* toolNamed("forge_create_merge_request")
        // No `target` parameter: the model has nothing to name.
        assert.deepStrictEqual(Object.keys(tool.parameters.fields), ["title"])
        const preview = yield* tool.confirm?.preview({ title: "New" }, callOf()) ??
          Effect.die("a write asks")
        assert.isNull(preview.target)

        // Outside a run: nothing to link. In a run: linked to it.
        yield* tool.handler({ title: "New" }, callOf())
        assert.deepStrictEqual(produced, [])
        assert.deepStrictEqual(yield* tool.handler({ title: "New" }, callOf("run-1")), {
          made: { kind: MR, id: "9", label: "New" },
        })
        assert.deepStrictEqual(produced, [["run-1", ["9"]]])
      }).pipe(Effect.scoped),
    ),
  )

  it.live("prepares a call of a function for a run's body, by its whole id, and no operation", () =>
    withCatalog(() =>
      Effect.gen(function* () {
        const catalog = yield* withForge
        yield* catalog.registerFunction("forge", readMr())
        yield* catalog.registerOperation("forge", { ...readMr(), id: "only_a_tool" })
        const operations = yield* Operations
        const call = yield* operations.prepare(
          "forge.read_merge_request",
          { _tag: "Ref", ref: { kind: MR, id: "4" } },
          { depth: 1 },
        )
        assert.deepStrictEqual(call.target, { kind: MR, id: "4", label: `${MR}:4` })
        assert.deepStrictEqual(call.input, { depth: 1, note: null })
        for (const id of ["forge.nothing", "forge.only_a_tool"]) {
          const unknown = yield* Effect.flip(
            operations.prepare(id, { _tag: "OfRun", targets: null }, {}),
          )
          assert.strictEqual(keyOf(unknown.message), "core.targets.functionUnknown")
          assert.include(unknown.reason, id)
        }
      }).pipe(Effect.scoped),
    ),
  )

  it("gives records, and lists of records, as JSON objects in the tool's parameters", () => {
    const finding = {
      record: { id: "string", line: "number", tags: { list: "string" } },
      required: ["id"],
    } as const
    const parameters = parametersOf([
      { name: "one", type: finding, label: literal("One") },
      { name: "many", type: { list: finding }, label: literal("Many"), required: false },
    ])
    const decode = Schema.decodeUnknownExit(parameters as unknown as Schema.Codec<unknown>)
    assert.strictEqual(
      decode({ one: { id: "a", tags: ["x"] }, many: [{ id: "b" }] })._tag,
      "Success",
    )
    assert.strictEqual(decode({ one: { line: 1 } })._tag, "Failure")
    const json = JSON.stringify(Schema.toJsonSchemaDocument(parameters))
    assert.include(json, '"required":["id"]')
    assert.include(json, '"tags":{"type":"array"')
  })
})
