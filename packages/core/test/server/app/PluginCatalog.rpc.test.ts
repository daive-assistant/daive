import {
  Allow,
  type CatalogSnapshot,
  Deny,
  dataSourceId,
  ME_GRANT,
  type Session,
  type TargetLookup,
} from "@daive/sdk/contracts"
import { assert, describe, layer } from "@effect/vitest"
import { Effect } from "effect"
import { coreClient, HeldSessions, pluginClient, TestApp } from "../../../src/testing/index.ts"
import { Tally } from "../../fixtures/plugins/tally/src/shared/plugin.ts"
import { conversation, first, keyOf, TALLY } from "../../helpers.ts"
import { SESSION_FOLDER } from "../../sessionFolder.ts"

/** The one instance of Tally's data source, as the core names it. */
const TICKS = dataSourceId("tally", "ticks", "all")

const TICK = "tally.tick"

/** The counter goes up by `count` and the store reads it: Tally's ticks are its targets. */
const bumped = (count: number) =>
  Effect.gen(function* () {
    const client = yield* coreClient
    const tally = yield* pluginClient(Tally)
    for (let i = 0; i < count; i++) yield* tally.Bump()
    yield* client.RefreshDataSource({ id: TICKS })
  })

/** The snapshot of the tick `id` once the catalog publishes it so that `when` holds. */
const tickWhen = (id: string, when: (lookup: TargetLookup) => boolean) =>
  Effect.gen(function* () {
    const client = yield* coreClient
    const [found] = yield* first(client.WatchTargets({ refs: [{ kind: TICK, id }] }), (all) =>
      all.every(when),
    )
    if (found?._tag !== "Found") return yield* Effect.die(`The tick ${id} is not found.`)
    return found.snapshot
  })

/** The session `id` once it waits on a request; that request. */
const waitingOn = (id: string) =>
  Effect.gen(function* () {
    const client = yield* coreClient
    const all = yield* first(client.WatchSessions(), (all: ReadonlyArray<Session>) =>
      all.some((one) => one.id === id && one.pending.length > 0),
    )
    const [request] = all.find((one) => one.id === id)?.pending ?? []
    if (request === undefined) return yield* Effect.die("The session asks nothing.")
    return request
  })

/** The parity the store holds of the tick `id`, once the counter was read again. */
const storedParity = (id: number) =>
  Effect.gen(function* () {
    const client = yield* coreClient
    const tally = yield* pluginClient(Tally)
    yield* client.RefreshDataSource({ id: TICKS })
    return (yield* tally.Ticks({})).find((tick) => tick.id === id)?.parity
  })

const hasTally = (snapshot: CatalogSnapshot) =>
  snapshot.targetKinds.some((kind) => kind.kind === TICK) && snapshot.operations.length >= 2

// Real sockets and timers: run on the live clock instead of TestClock.
layer(TestApp({ plugins: [TALLY] }), { excludeTestServices: true })("a plugin's catalog", (it) => {
  describe("its target kind, of its store", () => {
    it.effect("is listed whole, with its fields and the events about its rows", () =>
      Effect.gen(function* () {
        const client = yield* coreClient
        const snapshot = yield* first(client.WatchCatalog(), hasTally)
        const kind = snapshot.targetKinds.find((one) => one.kind === TICK)
        assert.strictEqual(kind?.plugin, "tally")
        assert.isTrue(kind?.parses)
        assert.deepStrictEqual(
          kind?.fields.filter((one) => !one.builtin).map((one) => [one.name, one.lazy]),
          [
            ["parity", false],
            ["square", true],
          ],
        )
        // Its store is listed beside, by whole names: what the code I write may read.
        assert.deepStrictEqual(
          (yield* first(client.WatchCatalog(), (one) => one.stores.length > 0)).stores,
          [
            {
              plugin: "tally",
              kinds: [{ kind: TICK, id: "number", fields: { parity: "string" } }],
              sources: [
                { source: "tally.ticks", label: { key: "tally.sourceLabel" }, kinds: [TICK] },
              ],
            },
          ],
        )
        // Its events are those Tally declares about a tick: it declares none of its own.
        assert.deepStrictEqual(kind?.events.map((event) => event.name).sort(), [
          "tally.tick.added",
          "tally.tick.flipped",
        ])
        // Every write asks; a read does not.
        assert.deepStrictEqual(
          snapshot.operations
            .filter((one) => one.plugin === "tally")
            .map((one) => [one.id, one.kind, one.effect, one.confirm])
            .sort(),
          [
            ["tally.flip", TICK, "write", true],
            ["tally.parity", TICK, "read", false],
          ],
        )
      }),
    )

    it.effect("publishes the rows the store reads, parses them and reads a field on demand", () =>
      Effect.gen(function* () {
        const client = yield* coreClient
        yield* bumped(2)
        const second = yield* tickWhen("2", (one) => one._tag === "Found")
        assert.deepStrictEqual(
          { label: second.label, title: second.title, values: second.values },
          { label: "tick#2", title: "Tick 2", values: { parity: "even" } },
        )

        const parsed = yield* client.ListParsedTargets({ text: " tick#1 " })
        assert.deepStrictEqual(
          parsed.map((one) => one.ref),
          [{ kind: TICK, id: "1" }],
        )
        assert.deepStrictEqual(yield* client.ListParsedTargets({ text: "tick#99" }), [])

        const reads = yield* client.ListLaunchReads({
          reads: [
            { _tag: "Field", target: { kind: TICK, id: "2" }, field: "square" },
            { _tag: "Field", target: { kind: TICK, id: "2" }, field: "parity" },
            { _tag: "Field", target: { kind: TICK, id: "99" }, field: "square" },
          ],
        })
        assert.deepStrictEqual(
          reads.map((one) => one.state._tag === "Done" && one.state.value),
          [4, "even", false],
        )
        const [gone] = yield* client.ListTargets({ refs: [{ kind: TICK, id: "99" }] })
        assert.strictEqual(gone?._tag, "Gone")
        assert.strictEqual(gone?._tag === "Gone" && keyOf(gone.reason), "tally.tickMissing")
      }),
    )
  })

  describe("its operations, called by a session", () => {
    it.effect("a read runs at once, without asking", () =>
      Effect.gen(function* () {
        const client = yield* coreClient
        yield* bumped(1)
        yield* tickWhen("1", (one) => one._tag === "Found")
        const { id } = yield* (yield* HeldSessions).create({
          grant: ME_GRANT,
          cwd: SESSION_FOLDER,
          permissionMode: "auto",
        })
        yield* client.SendToSession({ id, text: 'call tally_parity {"target":"tick#1"}' })
        assert.include(
          yield* conversation(client.WatchSession({ id })),
          'ToolResult: {"parity":"odd"}',
        )
      }).pipe(Effect.scoped),
    )

    it.effect("a write is not given to a session that does not name it", () =>
      Effect.gen(function* () {
        const client = yield* coreClient
        yield* bumped(1)
        yield* tickWhen("1", (one) => one._tag === "Found")
        const { id } = yield* (yield* HeldSessions).create({
          grant: ME_GRANT,
          cwd: SESSION_FOLDER,
          permissionMode: "auto",
        })
        yield* client.SendToSession({ id, text: 'call tally_flip {"target":"tick#1"}' })
        const said = yield* conversation(client.WatchSession({ id }))
        assert.isTrue(
          said.some(
            (line) => line.startsWith("ToolResult:") && line.includes("No tool tally_flip"),
          ),
          said.join("\n"),
        )
        // Nothing was asked: there was nothing to call.
        const sessions = yield* first(client.WatchSessions())
        assert.deepStrictEqual(sessions.find((one) => one.id === id)?.pending, [])
      }).pipe(Effect.scoped),
    )

    it.effect("a write asks on the core's preview; denied it writes nothing, allowed it does", () =>
      Effect.gen(function* () {
        const client = yield* coreClient
        const tally = yield* pluginClient(Tally)
        yield* bumped(3)
        yield* tickWhen("3", (one) => one._tag === "Found")
        const before = yield* storedParity(3)
        assert.strictEqual(before, "odd")
        // A write is given to the sessions that name it, as an action's `tools` do.
        const { id } = yield* (yield* HeldSessions).create({
          grant: ME_GRANT,
          cwd: SESSION_FOLDER,
          permissionMode: "auto",
          tools: ["tally_flip"],
        })

        // Even in the auto mode, it asks, on what will be written.
        yield* client.SendToSession({
          id,
          text: 'call tally_flip {"target":"tick#3","note":"why not"}',
        })
        const request = yield* waitingOn(id)
        assert.strictEqual(request.tool, "mcp__daive__tally_flip")
        assert.deepStrictEqual(request.grants, [])
        assert.strictEqual(request.preview?.operation, "tally.flip")
        assert.deepStrictEqual(request.preview?.target, { kind: TICK, id: "3", label: "tick#3" })
        assert.deepStrictEqual(
          request.preview?.facts.map((fact) => [keyOf(fact.label), fact.value]),
          [["tally.noteLabel", "why not"]],
        )

        // Denied: nothing is written at the counter.
        yield* client.AnswerPermission({
          id,
          requestId: request.id,
          decision: new Deny({ reason: "" }),
        })
        yield* conversation(client.WatchSession({ id }))
        assert.strictEqual(yield* storedParity(3), "odd")
        assert.deepStrictEqual(
          (yield* tally.History({ id: 3 })).filter((event) => event.name === "tally.tick.flipped"),
          [],
        )

        // Allowed, even "always": this call alone, and the next asks again.
        yield* client.SendToSession({ id, text: 'call tally_flip {"target":"tick#3"}' })
        const again = yield* waitingOn(id)
        assert.notStrictEqual(again.id, request.id)
        yield* client.AnswerPermission({
          id,
          requestId: again.id,
          decision: new Allow({ always: true }),
        })
        assert.include(
          yield* conversation(client.WatchSession({ id }), 2),
          'ToolResult: {"parity":"even"}',
        )
        assert.strictEqual(yield* storedParity(3), "even")
        // What the next read found changed is Daive's own doing.
        const flipped = (yield* tally.History({ id: 3 })).filter(
          (event) => event.name === "tally.tick.flipped",
        )
        assert.deepStrictEqual(
          flipped.map((event) => event.scope),
          [{ byDaive: true }],
        )

        yield* client.SendToSession({ id, text: 'call tally_flip {"target":"tick#3"}' })
        const third = yield* waitingOn(id)
        assert.notStrictEqual(third.id, again.id)
        yield* client.AnswerPermission({
          id,
          requestId: third.id,
          decision: new Deny({ reason: "" }),
        })
      }).pipe(Effect.scoped),
    )
  })
})
