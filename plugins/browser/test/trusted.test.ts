import { fileURLToPath } from "node:url"
import { coreClient, pluginClient, SandboxTestApp, until } from "@daive/sandbox/testing"
import { assert, describe, it, vi } from "@effect/vitest"
import { Effect, Stream } from "effect"
import { Browser } from "../src/shared/index.ts"

// The real app, its sandbox and a fake browser of its own process: slower under load.
vi.setConfig({ testTimeout: 60_000 })

const PROJECT = fileURLToPath(new URL("../../../examples/browser", import.meta.url))

describe("a site I trust", () => {
  it.live("is driven without a card, and marked so", () =>
    Effect.gen(function* () {
      const core = yield* coreClient
      const client = yield* pluginClient(Browser)
      yield* core.SetPluginSettings({
        plugin: "browser",
        values: { trusted: ["https://shop.example.com"] },
      })
      const workspaces = yield* until(core.WatchWorkspaces(), (all) => all.length > 0)
      const { id } = yield* core.CreateSession({ workspace: workspaces[0]?.id ?? "" })
      yield* core.SendToSession({ id, text: "/conversation orders-outside" })
      // The turn ends by itself: no card waits for me.
      const entries = yield* core.WatchSession({ id }).pipe(
        Stream.takeUntil(({ event }) => event._tag === "TurnFinished"),
        Stream.runCollect,
        Effect.timeout("30 seconds"),
      )
      assert.include(JSON.stringify(entries), "Order placed")
      const live = yield* until(client.WatchBrowser({ session: id }), (it) => it._tag === "Live")
      assert.strictEqual(live._tag === "Live" ? live.place : null, "trusted")
    }).pipe(Effect.provide(SandboxTestApp({ project: PROJECT, seed: "ready" })), Effect.scoped),
  )
})
