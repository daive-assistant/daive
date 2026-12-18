import type { ReloadNote } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import { reloadLineOf } from "../../../../src/server/sessions/domain/ModelTexts.ts"

const note = (over: Partial<ReloadNote>): ReloadNote => ({
  plugin: "linear",
  name: "Linear",
  outcome: "reloaded",
  ms: 212,
  error: null,
  busy: [],
  storeChanged: false,
  ...over,
})

describe("reloadLineOf", () => {
  it("says each outcome of a swap in one line", () => {
    assert.strictEqual(
      reloadLineOf(note({}), 0),
      "Daive reloaded the plugin linear with this change in 212 ms: the running app now uses it (types are not checked).",
    )
    assert.strictEqual(
      reloadLineOf(note({ storeChanged: true }), 0),
      "Daive reloaded the plugin linear with this change in 212 ms: the running app now uses it (types are not checked). Its store declaration changed: its cached rows were emptied and are read again in full.",
    )
    assert.strictEqual(
      reloadLineOf(
        note({ outcome: "kept", error: "SyntaxError: Unexpected token (src/server/sync.ts:88)" }),
        0,
      ),
      'Daive could not load the plugin linear with this change: "SyntaxError: Unexpected token (src/server/sync.ts:88)". The previous version still runs.',
    )
    assert.strictEqual(
      reloadLineOf(note({ outcome: "failed", error: "Boom" }), 0),
      'Daive loaded neither this change nor the previous version of the plugin linear: "Boom". Its pages and tools are off until it loads.',
    )
    assert.strictEqual(
      reloadLineOf(note({ outcome: "reloading", ms: 4_000 }), 0),
      "Daive is still reloading the plugin linear (4 s so far).",
    )
  })

  it("names what it waits for, and for how long it has run", () => {
    const busy = [{ kind: "run" as const, label: "fix-ci", since: 0, href: null }]
    assert.strictEqual(
      reloadLineOf(note({ plugin: "agents", outcome: "held", busy }), 4 * 60_000),
      "Daive will reload the plugin agents once 1 run of it ends (fix-ci, running for 4 min). Until then the previous version runs.",
    )
  })
})
