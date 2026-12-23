import { fileURLToPath } from "node:url"
import { coreClient, SandboxTestApp, sandboxClient, until } from "@daive/sandbox/testing"
import { Allow, type Session } from "@daive/sdk/contracts"
import { assert, describe, it, vi } from "@effect/vitest"
import { Effect, Stream } from "effect"

// The real app, its sandbox and its seeds: slower than the default under load.
vi.setConfig({ testTimeout: 60_000 })

/** The project of the example, whose sandbox these tests run (on a home of their own). */
const PROJECT = fileURLToPath(new URL("../../../examples/vault", import.meta.url))

/** What the tools of the turn `n` of the session `id` gave back, once it ended. */
const resultsOf = (id: string, n: number) =>
  Effect.gen(function* () {
    let finished = 0
    const entries = yield* (yield* coreClient).WatchSession({ id }).pipe(
      Stream.takeUntil(({ event }) => event._tag === "TurnFinished" && ++finished === n),
      Stream.runCollect,
      Effect.timeout("20 seconds"),
    )
    const turn = entries.map(({ event }) => event)
    const from = n === 1 ? 0 : turn.findIndex((one) => one._tag === "TurnFinished") + 1
    return turn.slice(from).flatMap((one) => (one._tag === "ToolResult" ? [one] : []))
  })

/** Says yes to the card the session `id` waits on. */
const sayYes = (id: string) =>
  Effect.gen(function* () {
    const core = yield* coreClient
    const all = yield* until(core.WatchSessions(), (sessions: ReadonlyArray<Session>) =>
      sessions.some((one) => one.id === id && one.pending.length > 0),
    )
    const pending = all.find((one) => one.id === id)?.pending[0]
    if (pending === undefined) return yield* Effect.die("no card")
    yield* core.AnswerPermission({ id, requestId: pending.id, decision: new Allow({}) })
    return pending
  })

describe("the sandbox of the vault", () => {
  it.live("gives Claude the use of a secret of Infisical, followed when it changes", () =>
    Effect.gen(function* () {
      const sandbox = yield* sandboxClient
      const core = yield* coreClient
      const vault = yield* until(core.WatchVault(), (it) => it.secrets.length > 0)
      const [bridge] = vault.bridges
      if (bridge === undefined) return assert.fail("no bridge")
      assert.deepStrictEqual(
        [bridge.type, bridge.known, bridge.problem, bridge.answeredAt],
        ["vault/infisical", true, null, null],
      )
      // The secret half of its settings is nowhere in what the web reads.
      assert.notInclude(JSON.stringify(vault), "sandbox-client-secret")
      assert.isNull(yield* core.TestBridge({ id: bridge.id }))

      const workspaces = yield* until(core.WatchWorkspaces(), (all) => all.length > 0)
      const { id } = yield* core.CreateSession({ workspace: workspaces[0]?.id ?? "" })
      yield* core.SendToSession({ id, text: "/conversation uses-a-secret" })
      const card = yield* sayYes(id)
      assert.include(JSON.stringify(card), "{{ACME_TOKEN}}")
      const [listed, read, written] = yield* resultsOf(id, 1)
      assert.include(JSON.stringify(listed), "ACME_TOKEN")
      assert.include(JSON.stringify(read), "main at 9f1c2ab")
      assert.include(JSON.stringify(written), "main at 41d07be")
      assert.notInclude(JSON.stringify([card, listed, read, written]), "acme-sandbox-token")

      // Changed in Infisical: the service refuses the old one, and the vault reads it again.
      yield* sandbox.Happen({ cue: "rotate" })
      yield* core.SendToSession({ id, text: "/conversation uses-a-secret" })
      yield* sayYes(id)
      const again = yield* resultsOf(id, 2)
      assert.include(JSON.stringify(again[1]), "main at 41d07be")

      yield* sandbox.Happen({ cue: "revoke" })
      yield* sandbox.Happen({ cue: "rotate" })
      yield* core.SendToSession({ id, text: "/conversation uses-a-secret" })
      yield* until(core.WatchVault(), (it) => it.bridges[0]?.problem === "refused")
      yield* sandbox.Happen({ cue: "restore" })
      assert.isNull(yield* core.TestBridge({ id: bridge.id }))
    }).pipe(Effect.provide(SandboxTestApp({ project: PROJECT, seed: "ready" })), Effect.scoped),
  )
})
